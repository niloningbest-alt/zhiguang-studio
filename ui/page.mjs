import { readFileSync } from 'node:fs'

// Only the artwork and layout helpers of the archived prototype are shared.
// Its timers, fake data, navigation, callbacks and model settings never run.
let cached
export function page() {
  if (cached) return cached
  const source = readFileSync(new URL('../design/v1.2/index.html', import.meta.url), 'utf8')
  function part(start, end) {
    const a = source.indexOf(start)
    const b = source.indexOf(end, a + start.length)
    if (a < 0 || b < 0) throw Error('Missing v1.2 layout fragment ' + start)
    return source.slice(a, b)
  }
  const shell = part('<!DOCTYPE', '<script>"use strict"')
    .replace(/<title>.*?<\/title>/, '<title>织光 Studio · G3 本机工作台</title>')
    .replace('</head>', '<link rel="icon" href="data:,">'+
      ['ui/app','ui/creative','catalog/view','adapters/catalog/view','ui/media']
        .map(path=>'<link rel="stylesheet" href="/'+path+'.css">').join('')+'</head>')
    .replace('<div id="overlay" hidden></div>', '<dialog id="popup" class="modal" aria-labelledby="popupTitle"></dialog>')
  const colors = [...part('const tViewCrew = [','const tViewDefaults').matchAll(/colors:(\[[^\]]+\])/g)]
    .map(m => '{colors:' + m[1] + '}')
  if (colors.length !== 8) throw Error('Missing v1.2 crew colors')
  const canvas = part('function crewCanvas(isHome)', '// Rows follow')
    .replace('isHome){', 'isHome, rows, crewFocus, observeTab, total, compactHeadline){')
    .replace('const rows=crewSnapshot()', '')
    .replace(' / 40', ' / ${total("num")}')
  const mini = part('function smallTeam(rows)', 'render();const demoTimer12')
    .replace('<div class="miniHub">', '<button data-role="0" class="miniHub">')
    .replace(' 总控 AI</div>', ' 总控 AI</button>')
    .replace('onclick="crewSelect(${x})"', 'data-role="${x}"')
  const graph = (canvas + mini)
    .replaceAll(/onclick="crewSelect\([^)]+\)"/g, '')
    .replaceAll(/onclick="(?:openWatch|jumpToFeed)\('(\w+)'\)"/g, 'data-feed="$1"')
    .replace('onclick="openWatch()"', 'data-feed="log"')
  const diagram = 'function diagram(nm,off,focusNode,statusAt){\n' +
    part('const pos=[[100,166]', 'const logs=[') +
    part('const lines=[[0,1],[1,2],[1,3]', 'const detail=logs[focusNode]')
      .replace(/const status=n<nm[^\n]+/, 'const status=statusAt(n)')
      .replace('onclick="chooseNode(${n})"', 'data-node="${n}"')
      .replace("n<nm?i('Check'", "status==='有记录'?i('Check'") +
    'return `' + part('<div class="diagram">', '<div class="flowlegend">') + '`\n}'
  cached = shell + `<script>
    window.artwork = (() => {
      ${part('const navs=[','let page=')}
      ${part('const esc=v=>','const total=k=>')}
      ${part('const meter=()=>','const tabBtn=')}
      ${part('function art(){','function hero(){')}
      ${part('function orb(m=40)', 'function composer()')}
      ${part('const flowRoles=[', 'const taskCost=')}
      ${part('const twoFigures=', 'function activeNode')}
      const tViewCrew=[${colors.join(',')}]
      ${part('function tViewGlyph(', 'function tViewArtwork(')}
      ${part('const roleMark=', 'function activeList()')}
      ${part('const crewPlace=', 'function crewSnapshot()')}
      ${graph}
      ${diagram}
      return {navs, esc, i, logo, photo, meter, art, orb, roleMark, crewCanvas, diagram, flowRoles}
    })()
  </script><script type="module" src="/ui/app.mjs"></script>` +
    source.slice(source.indexOf('<!-- ISC License'))
  return cached
}
