# D11 · 本机原片与生成适配

交接号 ZG-03-11。按 [C1 本机文件扩展](../../contracts/G3.md) 交给 D13。所有路径都由本机服务提供。工作台不接收浏览器指定的文件路径、平台地址、凭据或自报审核结果。

## 本地工作台

`index.mjs` 导出以下操作。上下文 `ctx` 和分镜 `shot` 从服务保存的已确认方案取得，见 [G3 样例](../../contracts/g3-sample.mjs)。

| 操作 | 输入和返回 |
| --- | --- |
| `await registerRaw({dir,file,ctx,shot,source:'import'})` | 校验服务端私有 MP4，返回绑定当前作品、版本、段号和参考图编号的原片。保留输入文件。 |
| `await registerImage({dir,file,account_id,sku_id,source:'import'})` | 登记 PNG，返回待审图片。人物与场景明确传 `sku_id:null`，原片必须有款式。 |
| `await generateOffline({dir,ctx,shot,render})` | 服务传入异步 `render({file,ctx,shot,kind})`，向指定临时路径写入 MP4。函数完成校验后返回原片。传 `kind:'image'` 时写入 PNG，省略分镜。 |
| `editReady({ctx,plan,assets,event_seq})` | 只交本作品本修订的原片数组。按段号排序，检查绑定、素材、时长和音轨，返回经过 `validateEdit` 与 `checkEdit` 校验的 C1 事件。 |

服务按 `join(dir,mediaName(asset))` 查找文件，按事务保存返回的资产记录与事件。检查通过后才将临时副本原子改名。记录含字节数、SHA-256、宽高、音轨和来源。来源仅允许 `import`、`local`、`offline`、`tianyue-mock`。生成图片始终保留生成标记，不能代替实物证据。D13 在生成前复查最新审批，显式处理复用。D12 在剪辑前重新打开并校验实际文件。仅有登记信息无法保证文件后来没有被修改。

本机需要 ffprobe 和 FFmpeg，可用 `FFPROBE_PATH` 与 `FFMPEG_PATH` 指定。解码只允许本地文件协议，禁止 MOV 外部轨道。尺寸上限 16,777,216 像素，图片上限 32 MiB，视频上限 512 MiB，单次探测或解码限时 120 秒。要求单路视频、至多一路音轨，视频轨实测时长与分镜相差最多 100 毫秒。对白须有音轨，静音镜头交 D12 去声。技术检查不能判定内容、声音是否确为对白或人物是否连续。

## 天悦异步协议演练

按[天悦公开文档](https://ai.tianyue.xyz/docs/tianyue-api.html)中的异步图像和视频接口实现协议映射。冻结的 `TIANYUE_API` 将官方地址固定为 `https://api.tianyue.xyz`，图像和视频分别使用 `/v1/video/generations` 与 `/v1/videos`，POST 创建，GET 追加任务号查询。真实配置的 `enabled` 固定为 false，初始化在读取凭据或发出请求前拒绝。界面、环境变量和参数都不能开通。没有真实模型目录、价格、登录、素材上传、计费或发布。本机工作台使用上面的离线回调。以下接口仅供隔离的 HTTP 测试。

1. 从 `tianyue.mjs` 创建 `api=createTianyue({mockOrigin,getCredential})`。只接受本机 `http://127.0.0.1` 加显式测试端口。凭据由服务回调临时提供，测试使用随机值。
2. `await api.submit({request_id,kind,ctx,shot,params,images})` 返回脱敏任务回执。视频从分镜取型号和提示词。按次模型的 duration 固定为 1，后缀为 -se 的模型填实际秒数。video_duration 始终填实际整秒数。异步图片使用 `kind:'image'`，以 `model_id,prompt` 代替分镜，duration 固定为 1。参数从冻结快照取 ratio、resolution。images 按引用顺序提供审核记录和已授权的公开网址，本版只检查格式，测试网址无实际请求。
3. `await api.query(ticket)` 每次只查一次，返回 queued、in_progress、completed 或 failed。由服务控制查询频率。只有已完成且能在同一模拟服务取回的结果才可登记。禁止重定向和外部下载，媒体链接不进入回执、事件或费用记录。
4. `await api.collect({dir,ticket,ctx,shot})` 复核任务绑定并接入同一登记流程。重启后可按已保存任务号重新查询并取回。重复请求与取回仅在同一适配器实例内去重。服务为同一数据目录保留一个实例，D10 保存发送意图和任务号，D13 持久保存已登记素材，重启优先核对原记录。
5. `RECEIPT_UNKNOWN` 时停止提交，先按可信任务号查询。没有可核对的任务号或账单时保留待核对。任务失败不能证明未扣费。下载失败只重查及重取原结果，暂停时不发新生成请求。模拟服务不做自动重试或实际扣费。

## 复测与回退

在仓库根目录执行 `node --test contracts/g3.test.mjs adapters/media/index.test.mjs adapters/media/tianyue.test.mjs`。测试用本机合成文件和临时回环 HTTP 服务，结束后清理。覆盖 A15 的登记交接及 A18、A19 的适配层场景。预算、暂停和跨服务恢复仍需 D13 同版联调。回退前停止新任务，冷备数据库与媒体目录，使用对应版本和成套副本另起目录恢复。
