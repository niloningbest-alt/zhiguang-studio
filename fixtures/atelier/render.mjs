// A continuous 21-second studio take and an 18-second still-life take.
// Pose, gaze, fabric, lighting and camera all use the same clock across each cut.
import {createCanvas,Path2D} from '@napi-rs/canvas'
const {PI,sin,cos,max,min,exp}=Math
const smooth=(x)=>{x=max(0,min(1,x));return x*x*(3-2*x)}
function key(t,keys){
  for(let n=1;n<keys.length;n++){
    const [start,a]=keys[n-1],[end,b]=keys[n]
    if(t<=end)return a+(b-a)*smooth((t-start)/(end-start))
  }
  return keys.at(-1)[1]
}
function noise(seed=31){
  return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
}

export function createStudio(){
  const frame=createCanvas(720,1280)
  let g=frame.getContext('2d')
  function layer(w,h,draw){
    const prev=g,c=createCanvas(w,h)
    g=c.getContext('2d')
    g.lineCap=g.lineJoin='round'
    draw()
    g=prev
    return c
  }
  function path(svg,fill,stroke,w=1){
    const p=typeof svg==='string'?new Path2D(svg):svg
    if(fill){g.fillStyle=fill;g.fill(p)}
    if(stroke){g.strokeStyle=stroke;g.lineWidth=w;g.stroke(p)}
    return p
  }
  function line(svg,color,width=1){path(svg,null,color,width)}
  function dot(x,y,r,h,color,angle=0,stroke,w=1){
    const p=new Path2D()
    p.ellipse(x,y,r,h,angle,0,PI*2)
    return path(p,color,stroke,w)
  }
  function rect(x,y,w,h,color){
    g.fillStyle=color
    g.fillRect(x,y,w,h)
  }
  function gradient(gr,colors){
    colors.forEach((c,i)=>gr.addColorStop(i/(colors.length-1),c))
    return gr
  }
  const lin=(x,y,ex,ey,...colors)=>gradient(g.createLinearGradient(x,y,ex,ey),colors)
  const rad=(x,y,r,...colors)=>gradient(g.createRadialGradient(x,y,0,x,y,r),colors)
  const gold=(x,y,ex,ey)=>lin(x,y,ex,ey,'#b36528','#fff6b9','#de9437','#fff3ad','#9f5520')
  function at(x,y,angle=0,sx=1,sy=sx){
    g.save()
    g.translate(x,y)
    if(angle)g.rotate(angle)
    g.scale(sx,sy)
  }
  function end(){g.restore()}
  function clip(p){g.save();g.clip(p)}
  function texture(width,height,seed){
    const rnd=noise(seed)
    return layer(width,height,()=>{
      const data=g.createImageData(width,height)
      for(let i=0;i<data.data.length;i+=4){
        const v=rnd()
        data.data[i]=data.data[i+1]=data.data[i+2]=v<.5?10:252
        data.data[i+3]=rnd()*13
      }
      g.putImageData(data,0,0)
    })
  }
  const grain=texture(360,320,73)
  const flecks=layer(720,1280,()=>{
    g.globalAlpha=.47
    rect(0,0,720,1280,g.createPattern(grain,'repeat'))
  })

  // Window, reflected garden light and a small still life. These far layers are
  // cached at overscan, keeping their edges outside both moving camera crops.
  function branch(x,y,length,theta,shade,rnd){
    at(x,y,theta,length/200)
    line('M0 0 Q-16 -92 2 -201',shade?'#514732':'#8a844f',3)
    for(let i=0;i<8;i++){
      const u=i/8, side=i%2?1:-1
      at(-17*u+22*u*u,-25-25*i,side*(.69+rnd()*.72),(.82+.35*rnd())*side,1.4-.64*u)
      const green=shade?['#274747','#526952','#35574a','#6d8255']:['#92a36a','#aab36a','#77925d','#8fa35e']
      path('M0 0 C-14 -17 -32 -47 2 -90 Q33 -44 0 0',lin(0,0,12,-82,green[i%4],green[(i+1)%4]))
      path('M0 0 C17 -28 20 -55 2 -90 Q8 -34 0 0','#ffedac30')
      line('M-1 4 Q6 -33 2 -87','#f7edb45b',1)
      end()
    }
    end()
  }
  const room=layer(1240,1880,()=>{
    const rnd=noise()
    g.translate(620,600)
    rect(-620,-600,1240,1880,lin(-80,-420,380,950,'#f4e8cd','#f9dfbb','#d3a27d','#ac775c'))
    // Sun patches and deep window reveal.
    path('M-330 -337L574 74V365L-330 -32ZM-330 5L574 425V845L-330 427Z','#fff9db81')
    rect(-620,-600,497,1360,lin(0,-200,0,550,'#acd3cb','#eaf2cd','#f9ecc1','#b4c07f'))
    for(let i=0;i<300;i++){
      const x=rnd()*535-660,y=rnd()*870-175,r=10+rnd()*126
      dot(x,y,r,r,rad(x,y,r,['#91b97580','#fffee995','#fffcdee8','#628d6646'][i%4],'#fffffc00'))
    }
    for(const [x,y,a,b] of [[-445,-620,34,1315],[-164,-620,43,1315],[-620,-56,495,31],[-620,330,493,25],[-620,644,530,75]]){
      rect(x,y,a,b,a<b?lin(x,0,x+a,0,'#b68a60','#f7ecc1','#fffce3','#e6bb84'):lin(0,y,0,y+b,'#fff9da','#f5e1b0','#bc8c63'))
    }
    path('M-618 659L-106 650L-66 714L-615 748Z','#fff0ca')
    path('M-616 741L-66 714V749L-616 784Z',lin(0,713,0,763,'#bc8756','#9c6448'))
    // Sheer curtain draping along the lit window.
    path('M-181 -595C-206 -95 -272 189 -167 550L-120 655L-12 655Q-117 355 -68 -587Z',
      lin(-214,0,-70,0,'#fffdeca3','#fff7ded1','#e4bd9349','#fff8ddae','#fff8e6ee'))
    line('M-102 -458 Q-180 383 -50 630','#ffffe890',5)
    // Framed paper print.
    at(195,-219)
    rect(9,8,286,380,'#8a543d47')
    rect(0,0,285,379,'#85583d')
    rect(4,4,276,370,'#dfac71')
    rect(11,11,262,356,'#fff5d6')
    rect(37,38,209,300,'#f1d7ac')
    dot(129,126,50,50,'#db7d4b')
    path('M37 202Q108 106 246 236V338H37Z','#b7ad77')
    path('M37 280Q149 237 246 170V338H37Z','#78927c')
    path('M37 240Q136 234 246 316V338H37Z','#476765')
    end()
    // Tapered teak console and ceramics.
    path('M151 472L565 466L603 532L111 536Z','#ce8956')
    rect(111,530,523,91,lin(0,530,0,621,'#b97746','#865135','#844935'))
    rect(113,530,528,7,'#e6a469')
    for(const x of [140,537]){
      path('M'+x+' 593l36 0 -47 595h-20Z','#854a30')
    }
    dot(358,575,9,9,gold(352,565,366,582))
    at(306,477)
    dot(21,13,104,18,'#713d2e61')
    for(let i=0;i<8;i++){
      const x=(rnd()-.48)*248,y=-195-rnd()*157
      line('M0 -60Q'+x*.85+' -180 '+x+' '+y,'#5b734b',3)
      at(x,y,rnd())
      for(let j=0;j<8;j++){
        g.rotate(PI/4)
        dot(0,-14,8,16,j%2?'#fff1bc':'#fff9d8')
      }
      dot(0,0,11,11,'#df8534')
      end()
    }
    branch(0,-92,153,-.78,true,rnd)
    branch(-5,-88,132,1.25,false,rnd)
    path('M-25 -167H25Q17 -121 46 -98Q92 -58 48 0Q0 18 -48 0Q-87 -65 -46 -97Q-18 -123 -25 -167',
      lin(-70,-16,63,-2,'#784b38','#c7814a','#e5a563','#ae5e3b','#884232'))
    line('M-24 -166Q0 -158 24 -166','#f8cd90',4)
    line('M-57 -68Q-62 -52 -57 -34','#f8cc8988',7)
    end()
    branch(-469,1060,558,.37,true,rnd)
    branch(-529,921,359,.84,true,rnd)
    branch(-487,729,351,.23,false,rnd)
    rect(-620,-600,1240,1880,rad(-315,8,621,'#fffacc98','#ffe7aa00'))
  })
  // Two interlocking yarn strokes form a knit stitch. Build a three-times
  // master so the same stitch and the bound edges survive the detail shots.
  const stitches=layer(72,66,()=>{
    const rnd=noise(412)
    g.scale(3,3)
    for(let x=0;x<24;x+=8){
      rect(x,0,8,22,lin(x,0,x+8,0,'#171b2744','#babcc62c','#ffffff11','#15151e37'))
      for(let y=-1;y<22;y+=5.5){
        at(x+4,y)
        line('M-2 -2Q-2 1 0 3Q2 1 2 -2','#16151f73',1.45)
        line('M-2 -2Q-2 1 0 3','#e3e1e336',1.1)
        line('M2 -2Q2 1 .5 2','#ffeacc2b',.72)
        end()
      }
    }
    for(let i=0;i<58;i++){
      dot(rnd()*24,rnd()*22,.25,.61,'#ede0d433',rnd())
    }
  })
  const neck='M-93 -5C-92 47 -53 87 0 87C53 87 92 47 93 -5'
  const cutout='M141 11C126 80 132 167 172 204'
  const bodyShape=neck+'L141 11C126 80 132 167 172 204C178 280 144 345 147 416Q149 462 159 509Q5 540 -159 509Q-149 462 -147 416C-144 345 -178 280 -172 204C-132 167 -126 80 -141 11Z'
  const trim=(svg,w)=>{
    g.lineCap='butt'
    line(svg,'#22252c',w+3)
    line(svg,lin(-170,0,170,0,'#6d7075','#55565d','#3f4149','#56555b','#39383f'),w)
    g.setLineDash([.75,3.1])
    g.lineCap='butt'
    line(svg,'#ccccce59',w-1)
    g.setLineDash([])
    g.lineCap='round'
  }
  function jersey(hanging){
    return layer(1200,1695,()=>{
      g.scale(3,3)
      g.translate(200,22)
      const body=path(bodyShape,lin(-183,222,181,211,'#30323c','#73737b','#61616b','#494a54','#56565e','#34353d','#252732'),'#2b2628',2)
      clip(body)
      rect(-191,-10,390,550,lin(0,-7,0,530,'#ffffff21','#fff8f112','#fff2e420','#20222b2c','#21232d30','#08081239'))
      path('M-138 -6 Q-84 128 -122 187 Q-93 148 -113 -5','#fff7e621')
      path('M144 161Q89 219 11 224Q76 231 144 161','#1b192027')
      const folds=hanging?[
        'M-146 35Q-113 182 -141 521Q-76 196 -146 35',
        'M65 104Q104 280 63 533Q120 266 65 104',
        'M-36 151Q-4 295 -31 531Q18 273 -36 151',
        'M164 229Q110 366 144 530Q123 423 164 229'
      ]:[
        'M-164 207Q-116 259 -54 270Q-123 272 -164 207',
        'M151 256Q61 303 -6 295 Q92 314 151 256',
        'M-149 441Q-92 473 45 467Q-102 488 -149 441',
        'M148 400C105 423 60 424 3 453Q123 421 148 400',
        'M-155 486Q-84 511 66 495Q-86 519 -155 486'
      ]
      for(const s of folds){
        at(-3,7)
        path(s,'#fff1d613')
        end()
        path(s,'#14141c46')
      }
      at(0,0,0,1/3)
      rect(-580,-36,1160,1640,g.createPattern(stitches,'repeat'))
      end()
      rect(-190,-10,380,545,g.createPattern(grain,'repeat'))
      // Narrow braided columns flank the ribs.
      for(const x of [-112,112]){
        for(let y=3;y<532;y+=14){
          at(x,y)
          const braid='M-4 0C-4 5 4 9 4 14M4 0Q4 3 1 6M-1 8Q-4 11 -4 14'
          line(braid,'#1b1c2580',4)
          at(-.8,-1)
          line(braid,'#a0a0a690',2)
          end()
          end()
        }
      }
      end()
      for(const side of [-1,1]){
        at(0,0,0,side,1)
        trim(cutout,12)
        line('M132 10C117 81 124 171 162 206','#dddddc60',1.2)
        line('M94 -6L143 11','#262630',2)
        end()
      }
      trim(neck,16)
      line('M-84 -6C-78 46 -47 78 0 78C47 78 78 46 84 -6','#ede5db6b',1.7)
      line('M-97 2C-91 57 -53 98 0 98C53 98 91 57 97 2','#aaaaae86',1.4)
      trim('M-156 499Q-10 525 156 499',31)
      line('M-155 483Q0 507 155 483','#b3b3b481',1.5)
      line('M-155 505Q0 531 155 505','#16161e80',1)
    })
  }
  const worn=jersey(false),loose=jersey(true)
  function display(t){
    const sway=.026*sin(.94*t+.6)+.008*sin(2.1*t)
    const turn=.945+.052*cos(t*.95)
    const bar=lin(0,-164,0,-143,'#713919','#e3ac6e','#fff0ae','#985226','#754020')
    rect(-680,-164,1360,21,bar)
    at(0,-155,sway,turn,1)
    g.translate(0,155)
    const hook='M0 -37V-82C0 -104 29 -104 29 -137C29 -177 -29 -179 -29 -144'
    line(hook,'#713919',8)
    line(hook,gold(-25,-162,19,-126),6)
    line('M-26 -153Q-11 -179 16 -162','#fffde1',2)
    // Inner back panel, visible above the front neckline.
    path('M-144 14Q-76 0 -57 4Q0 17 57 4Q78 1 144 14L102 156H-102Z',
      lin(0,-3,0,109,'#24242b','#393940','#191921'))
    path('M-20 -59Q0 -68 20 -59C38 -34 148 -26 189 16Q200 33 184 40Q160 40 107 23C56 -2 36 14 0 17C-34 14 -59 -2 -107 23Q-160 40 -184 40Q-200 33 -189 16C-148 -26 -38 -34 -20 -59',
      lin(-8,-66,0,43,'#a35f39','#efbb78','#e3a25f','#ab5f32','#874222'),'#945634',1.8)
    line('M-177 14Q-68 -22 0 -36Q56 -20 184 16','#ffebbb74',3)
    line('M-67 0Q0 -17 68 0','#78402954',1.7)
    rect(-19,21,38,27,'#eed6a6')
    line('M-17 24H17M-17 45H17M-4 41L4 28','#987451',1)
    path('M-2 39Q-10 39 -10 31Q-4 31 -2 39M0 36Q4 30 10 32Q7 38 0 36','#987451')
    g.drawImage(loose,-200,-22,400,565)
    // A broad moving window reflection follows the fabric, never the lens.
    clip(new Path2D(bodyShape))
    const reflection=-158+66*sin(1.03*t)
    rect(-194,-12,390,550,lin(reflection-94,0,reflection+120,12,'#fff1d200','#fff6da18','#fff1d200'))
    end()
    end()
  }
  const skinEdge='#aa6450'
  function skin(x,y,xx,yy){
    return lin(x,y,xx,yy,'#ffd799','#ffdbad','#f6b283','#d37a5e','#ae574a')
  }
  // The bob swings slightly behind the head. Long hair wisps get a phase lag.
  function hairBack(t){
    const arc=sin(2.1*t)
    at(0,-5,.015*arc)
    const hair='M-123 -7Q-132 -146 -16 -161Q105 -185 129 -33C146 25 112 90 158 135Q146 138 133 127Q150 169 115 187Q126 175 127 159Q91 200 18 169Q-36 188 -103 169Q-149 170 -161 138Q-135 146 -136 124Q-156 143 -179 126C-138 127 -124 54 -123 -7'
    path(hair,lin(-161,-107,145,24,'#af643e','#613429','#2e1d20','#24191c','#4b2822'),'#442327',2)
    path('M-94 31C-100 81 -126 131 -156 140Q-129 143 -105 119Q-115 147 -134 156Q-95 164 -66 133Q-78 154 -88 160Q-48 152 -39 123Z','#7a402e')
    path('M-112 -4C-103 65 -121 124 -175 125Q-125 144 -100 73Z','#f29959')
    for(let i=0;i<6;i++){
      at(0,0,.023*i)
      line('M-105 -48Q-101 119 -162 129',i%2?'#912f2294':'#ffd284a6',.92)
      end()
    }
    end()
  }

  function eye(side,openness,look,up,brow){
    at(side*47,6,0,side,1)
    // High arched brows, lid crease and tapered lash.
    at(0,brow)
    path('M-29 -25C-15 -30 -1 -42 27 -34L39 -29C14 -36 6 -34 -18 -23Q-26 -19 -29 -25','#4f2924')
    line('M-22 -26Q10 -42 37 -29','#7f3d2b',1)
    end()
    dot(0,-5,37,20,rad(1,-5,32,'#9c3d3569','#c3473100'))
    const a=openness
    at(0,6*(1-a),-.06,1,max(.04,a))
    const outline=path('M-26 4Q-10 -17 13 -11Q24 -10 26 -5Q16 12 -1 11Q-20 11 -26 4','#fff0d9')
    clip(outline)
    const x=side*look-2
    dot(x,up,13.3,14.6,lin(0,-12,0,13,'#22141b','#41211e','#804029','#cd8551'),0,'#321b20',1.2)
    dot(x,up-2,7.5,10,'#24171b')
    path('M-31 4Q-9 -12 27 -2V-20H-31Z','#6229304d')
    dot(x-5*side,up-5,3.1,3.5,'#fff8e9')
    dot(x+4*side,up+5,1.55,1.5,'#ffdf9d')
    end()
    line('M-10 11Q6 15 21 3','#814842',1.1)
    end()
    const lift=7-20*a
    path('M-27 7Q-3 '+(lift-10)+' 22 '+(-7*a+3)+'L33 '+(-12*a+1)+'Q28 '+(-4*a+8)+' 15 '+(-5*a+5)+'Q-7 '+(lift-3)+' -27 7','#2c181b')
    line('M-28 6Q-7 '+(lift-8)+' 21 '+(-9*a+6),'#321b1d',2.1)
    line('M-22 -4Q-1 '+(lift-12)+' 15 '+(lift-4),'#9d5444',1.1)
    line('M16 '+(2-7*a)+'Q25 '+(-6*a)+' 29 '+(-15*a),'#24191e',1.4)
    line('M-13 14Q-2 17 5 16','#fff5ca',1.4)
    end()
  }
  function lips(t,amount){
    const h=amount*(10+7*(.5+.5*sin(27*t)))
    at(0,67,0,1-.11*amount*(1+sin(22*t)),1)
    const smile=4+2*sin(t*1.2)
    path('M-30 -3Q-9 -11 -3 -7Q0 -5 5 -7Q13 -9 30 -3Q5 '+(17+h)+' -11 '+(9+h*.81)+'Q-20 5 -30 -3',
      lin(0,-8,0,h+11,'#9c3833','#da5b4e','#ec8d70'))
    const mouth=path('M-29 -3Q-15 1 0 '+(.8-h*.28)+'Q16 1 29 -3Q10 '+(smile+h*1.5)+' -8 '+(2+h)+'Q-23 1 -29 -3','#792829','#93372d',1)
    if(h>1.8){
      clip(mouth)
      dot(0,-5,23,5+h*.19,'#fff7de')
      dot(0,6+h*.95,14,h*.41,'#e87463')
      end()
    }
    line('M-8 '+(6+.89*h)+'q5 1 10 0','#ffd5a2',1.55)
    line('M-32 -4l3 2M29 -2l3 -3','#a24e3e',1.6)
    end()
  }
  function portrait(t,say,yaw){
    const lid=[1.06,2.85,4.77,7.04,9.48,11.03,14.9,16.4,19.25].reduce((a,x)=>min(a,smooth(Math.abs(t-x)/.11)),1)
    const look=key(t,[[0,-2],[.42,-5],[2.46,-5],[2.78,1],[4.22,0],[4.59,3],[5.03,0],[6,0],[6.4,4],[7.11,3],[7.4,0],[10.1,0],[10.8,4],[12,1],[15.6,-3],[19.4,0]])
    const down=key(t,[[0,0],[4.15,0],[4.6,5],[5.08,0],[9.7,0],[11,6],[15,3],[16.6,0]])
    const brow=key(t,[[0,0],[1.6,-2],[2.6,-6],[3.4,0],[7,-3],[8,0],[8.6,-3],[9,0]])
    for(const s of [-1,1]){
      at(s*101,29,0,s,1)
      path('M-16 -16C11 -54 38 -29 19 10Q8 42 -12 24Z',skin(-4,-6,24,10),skinEdge,1.3)
      path('M0 -16C23 -31 19 4 4 10Q12 0 3 -4Q7 -19 15 -16Q11 -24 0 -16','#bd624e')
      end()
    }
    const face='M-106 -7C-115 -116 -58 -152 6 -148Q119 -137 103 -2Q100 59 75 79C46 103 23 123 0 123C-18 123 -57 95 -77 77Q-98 57 -106 -7'
    clip(path(face,lin(-109,-13,105,13,'#ffd394','#ffdfb0','#ffd7a5','#f8b987','#d9795b'),skinEdge,1.7))
    path('M-124 -26Q-55 -60 45 -87Q79 -42 93 -31L108 8L115 -156H-124Z','#a748386b')
    path('M-105 0Q-89 77 -45 90Q-25 105 0 115Q37 104 92 52L37 129H-105Z','#b24a3a46')
    for(const s of [-1,1]){
      const x=s*66+8*yaw
      dot(x,37,51,31,rad(x,35,43,'#e45b4c7d','#e9634700'))
    }
    at(yaw*12,down*.6)
    for(const s of [-1,1])eye(s,lid,look,down,brow*(s===1?1:.7))
    path('M5 6Q8 35 16 39Q11 47 0 46L-2 37Q7 35 5 6','#c165485c')
    path('M-6 10L-13 38L-1 39Q-6 26 -6 10','#ffecbf83')
    line('M-11 43Q-8 42 -6 45M6 45Q10 41 12 42','#aa5543',1.25)
    dot(-3,36,4,2.7,'#fff0c8')
    dot(56,40,1.6,1.7,'#68322b')
    lips(t,say)
    dot(-3,96,21,8,rad(-3,95,14,'#fff2c871','#fff2c800'))
    end()
    end()
    // Gold hoops swing with a slight delay.
    for(const s of [-1,1]){
      at(108*s,50,.10*sin(t*4.7+s*.11)-yaw*.074,s,1)
      dot(0,15,9.5,17,null,0,'#89491d',6.8)
      dot(0,15,9.5,17,null,0,gold(-5,-2,2,34),5.3)
      dot(-6.1,24,1.5,3.1,'#fffbcb',-.42)
      dot(0,0,4,5,gold(-3,-1,2,5))
      end()
    }
    // Asymmetric side part, hairline, copper light on the window side.
    at(yaw*4,-5,.006*sin(t*2.6))
    const left='M54 -88C-2 -64 -95 -61 -109 27Q-130 -1 -127 -51Q-113 -164 8 -163Q63 -165 70 -119Q68 -101 54 -88Z'
    path(left,lin(-121,-103,34,-76,'#ee9959','#82412c','#563025','#3a2021','#442522'))
    path('M34 -116C-48 -133 -113 -67 -110 -13Q-102 -91 -2 -105Q-48 -101 -90 -83Q-48 -121 34 -116','#b26b465e')
    path('M-126 -28Q-128 -148 -4 -162Q-111 -132 -126 -28','#ffc373')
    path('M-89 -88Q-55 -132 7 -132Q-40 -126 -89 -88','#ec9e6370')
    for(let i=0;i<8;i++){
      at(-2*i,-3*i,-i*.028)
      line('M57 -106C-14 -61 -121 -82 -101 31',i%3===0?'#fac17868':'#24151955',1.24)
      end()
    }
    path('M43 -102Q63 -124 49 -142C95 -147 150 -62 115 2Q86 -23 76 -56Q75 -68 66 -69Q68 -33 90 -26Q56 -31 43 -102',
      lin(44,-84,129,-65,'#3a2022','#633425','#301e1c'))
    line('M51 -136Q105 -107 108 -26M54 -112Q71 -59 104 -17','#c67e515e',1.6)
    line('M48 -148Q99 -158 130 -64','#442222',1.35)
    line('M51 -98Q3 -50 -55 -51M10 -152Q-98 -170 -128 -29','#643224',1.4)
    at(-91,-31,.033*sin(3*t))
    path('M6 -29C-19 18 5 49 3 84C0 115 -41 110 -22 149Q-52 120 -12 90C7 67 -34 13 6 -29',
      lin(-15,0,6,56,'#693325','#ad633e','#5f3529'))
    line('M3 -24C-31 24 16 46 -4 87Q-32 129 -13 143','#643325',1.3)
    end()
    end()
  }
  function trousers(t){
    at(0,479,.008*sin(t*1.05))
    const cut='M-149 -9Q-211 102 -199 269L-228 863H-16L-6 242L6 242L26 863H226L202 270Q209 105 149 -9Z'
    const fabric=path(cut,lin(-222,0,210,7,'#c89a70','#fff7db','#f4e8ca','#e5cbab','#faeaca','#ceaa82','#966650'),'#925941',2)
    clip(fabric)
    path('M-200 129Q-128 107 -101 34L-180 54Z','#c38b643d')
    path('M-101 59Q-157 309 -136 829L-168 820Q-167 491 -101 59M87 43Q106 262 143 826H74Q130 351 87 43','#ac83566b')
    path('M-83 56Q-136 319 -133 677Q-90 206 -83 56M82 48Q89 246 55 655Q103 493 82 48','#fffbe8b4')
    path('M-17 27Q11 130 -19 215L-78 239L-27 222L-3 241L6 241L45 212L6 225Q32 164 -17 27','#875c4452')
    path('M-192 164Q-127 126 -114 50Q-140 111 -192 144M204 164Q134 115 117 50Q152 125 206 140','#ae7958')
    line('M-115 61Q-139 119 -199 153M119 59Q153 130 203 152M10 34V164Q7 183 -17 188','#fff5dd',3)
    line('M-17 54L-10 221M83 58Q94 109 95 172M-101 58Q-117 122 -119 147','#ba916f',1.5)
    rect(-250,0,500,865,g.createPattern(grain,'repeat'))
    end()
    path('M-160 45Q0 68 160 45L161 58Q0 84 -161 58','#77442e54')
    const belt='M-152 1Q0 26 152 1L164 47Q0 72 -164 47Z'
    path(belt,lin(-165,0,158,27,'#704028','#ac653c','#873f27','#733721','#4e261b'),'#6a3821',1.75)
    line('M-151 6Q0 30 151 6M-160 43Q0 66 160 43','#da92577d',1.2)
    for(let i=0;i<3;i++)dot(49+i*17,35-i,2,2,'#351912')
    for(const x of [-101,105]){
      at(x,27,-.002*x)
      path('M-9 -28H9V31H-9Z',lin(-7,0,8,0,'#c59c74','#fcefcd','#d2b18b'),'#9d6844',1)
      end()
    }
    const buckle='M-21 17H19Q32 17 32 35Q32 54 19 54H-21Q-28 54 -28 47V24Q-28 17 -21 17Z'
    line(buckle,'#592b15',11)
    line(buckle,gold(-23,15,24,57),8)
    line('M0 35H34',gold(0,34,34,37),4.4)
    end()
  }
  function limb(x1,y1,x2,y2,a,b,forearm){
    const dx=x2-x1,dy=y2-y1,len=Math.hypot(dx,dy)
    at(x1,y1,Math.atan2(-dx,dy))
    const c=forearm?a*.23:0, side=x1>0
    const shade=forearm?lin(-a,0,a,0,'#ffdb9d','#f7ba8b','#e19171'):
      side?lin(-a,0,a,0,'#f3b584','#efae82','#df906f'):lin(-a,0,a,0,'#ffe3aa','#ffd494','#e8a279')
    path('M-'+a+' 0 Q-'+(a+c)+' '+len*.29+' -'+b+' '+len+'L'+b+' '+len+' Q'+(a+c)+' '+len*.36+' '+a+' 0 Z',shade)
    line('M'+a+' 0Q'+(a+c)+' '+len*.36+' '+b+' '+len,'#954f3e8c',1.65)
    line('M-'+(a-.5)+' 2Q-'+(a+c-.5)+' '+len*.29+' -'+(b-.6)+' '+(len-1),'#ffe7af96',2)
    dot(0,0,a,a,shade)
    dot(0,len,b,b,shade)
    end()
  }
  // Four relaxed fingers and opposing thumb. Rotating from the wrist keeps
  // the contact near the earring as the head tilts towards the hand.
  function hand(x,y,angle,side){
    at(x,y,angle,side,1)
    const flesh=lin(-31,-8,37,17,'#ffdb9d','#f7ba8b','#e19171')
    path('M-21 -5Q-25 27 -38 46C-50 57 -42 71 -29 59L-24 51Q-18 72 -7 74L26 67Q34 49 22 -7Z',flesh)
    line('M-22 -2Q-25 27 -38 46C-50 57 -42 71 -29 59L-20 51','#bd7157',1.8)
    for(const [x,y,w,length,angle] of [[21,55,6.5,42,.02],[9,60,7,52,.08],[-4,61,7.2,59,.14],[-18,55,7.5,59,.22]]){
      at(x,y,angle)
      const r=length
      path('M-'+w+' 1Q-'+(w+1)+' 29 -6 '+(r-8)+'Q-4 '+(r+6)+' 4 '+(r-2)+'Q8 '+(r-12)+' '+w+' 0',
        lin(0,0,0,r,'#f6ba8b','#ffca94','#ea966e'),'#c46d56',.95)
      dot(-.2,r-10,3.8,7.2,'#e49a82')
      line('M-2 '+(r-13)+'v5','#ffe6bfba',1)
      end()
    }
    if(side===-1){
      line('M-22 -2Q0 5 22 -2','#935430',8)
      line('M-22 -3Q0 4 22 -3',gold(-24,-2,21,0),6)
      dot(0,0,11,12,gold(-10,-10,6,11),0,'#874521')
      dot(0,0,7,8,'#f3e9cb')
      line('M-4 -3L0 0L3 -5','#6f462f',1.3)
    }
    end()
  }
  function model(t,say){
    const lift=key(t,[[0,0],[5.15,0],[6.45,1],[8.35,1],[9.75,.84],[10.65,.63],[12,.2],[12.7,0]])
    const yaw=key(t,[[0,-.3],[.85,-1],[2.5,-1],[3.17,0],[4.56,.3],[5.22,.04],[6.42,-.56],[7.96,-.36],[8.9,.05],[10.4,.69],[13.2,-.22],[16.7,-.8],[19.55,0],[21,.07]])
    const nod=key(t,[[0,0],[1.42,-.012],[2.6,.06],[3.08,0],[4.63,.09],[5.1,0],[6.4,.1],[7.25,.088],[8.5,-.035],[9.5,0],[10.6,.1],[13,0],[16.3,-.08],[19,.03]])
    const lean=.032*sin(t*.91)+.024*yaw
    const breath=3*sin(t*2.15),hx=yaw*14+lift*5,hy=-204+breath+2*sin(t*4.4)+say*2
    const left=key(t,[[0,0],[3.28,0],[4.7,1],[8.4,1],[10.58,.65],[13.2,.53],[15.3,.97],[17.9,1],[19.6,.05]])
    const elbowX=222+left*91,elbowY=305-35*left
    const wristX=219-left*45,wristY=566-79*left
    const rx=key(t,[[0,221],[4.14,232],[5.04,189],[5.57,91],[5.85,112],[6.4,144],[7.31,151],[8.38,146],[9.62,127],[10.66,94],[11.6,168],[12.29,212],[14.9,180],[16,160],[18.7,179],[20,228]])
    const ry=key(t,[[0,559],[4,558],[5,526],[5.58,237],[6.39,-45],[7.2,-36],[8.34,-44],[9.56,96],[10.69,199],[11.64,373],[12.64,561],[14.68,480],[16,473],[18.7,487],[20,554]])
    const rAngle=key(t,[[0,.08],[4.1,.12],[5.08,.34],[5.58,1.97],[6.48,2.64],[7.3,2.66],[8.44,2.65],[9.5,2.97],[10.72,2.38],[11.25,1.99],[12.6,.13],[14,.31],[18.74,.39],[20,.07]])
    const ex=key(t,[[0,224],[4.6,234],[5.45,310],[5.92,291],[6.44,282],[8.31,294],[9.53,299],[10.62,297],[11.55,260],[12.74,219],[14.6,302],[18.66,290],[20.36,220]])
    const ey=key(t,[[0,302],[5.27,300],[5.86,245],[6.46,183],[8.4,185],[9.86,263],[11.34,292],[14,289],[16,277],[20.42,299]])
    at(12*sin(t*.7)+yaw*22,1.7*sin(2*t),lean,1-.055*Math.abs(yaw),1)
    at(hx,hy,nod)
    hairBack(t)
    end()
    limb(-174,66+breath,-elbowX,elbowY,49,33)
    limb(174,66+breath,ex,ey,49,33)
    at(0,breath,0,1,1-breath/500)
    const shape=path('M-47 -135C-49 -15 -38 -30 -177 14Q-202 20 -213 43Q-186 169 -152 219H152Q186 169 213 43Q201 17 177 13C51 -24 43 -9 47 -135Z',
      lin(-204,10,220,43,'#ffdb9e','#ffda99','#fbc190','#ecab7d','#e39871'))
    clip(shape)
    path('M-54 -114L-49 -39Q-16 -17 25 31L49 -38L55 -130Z','#a347384b')
    path('M-58 -133Q-40 -62 54 -27L69 -136Z','#9b423d93')
    path('M-73 14Q-25 20 -7 39Q-16 25 -73 14M76 15Q23 19 8 35Q27 26 76 15','#b25c474e')
    line('M-166 14Q-65 -15 -54 -35','#ffdf9f',4)
    end()
    // Tiny gold pendant nestled above the collar.
    const chain='M-61 -21Q-46 23 0 51Q46 23 61 -21'
    line(chain,'#a1593a',2.6)
    line(chain,gold(-41,0,29,48),1.57)
    dot(0,54,5.2,7,gold(-4,49,4,62),0,'#98572b',.9)
    dot(-1,52,1.3,2.5,'#fff7da')
    g.drawImage(worn,-200,-22,400,565)
    end()
    trousers(t)
    at(hx,hy,nod)
    portrait(t,say,yaw)
    end()
    limb(-elbowX,elbowY,-wristX,wristY,33,21,true)
    hand(-wristX,wristY,-.10-left*.36,-1)
    limb(ex,ey,rx,ry,33,21,true)
    hand(rx,ry,rAngle,1)
    end()
  }
  function lens(t,clip){
    if(clip==='product'||clip==='silent'){
      return [
        key(t,[[0,1.29],[2.13,1.43],[5.14,1.69],[7.8,1.42],[9.15,1.52],[12,2.89],[14.6,2.68],[17.7,1.4]]),
        key(t,[[0,23],[3,0],[5.3,-47],[7.8,0],[11,-54],[12.7,-65],[15.1,46],[17.8,0]]),
        key(t,[[0,197],[3,192],[5.7,173],[7.7,196],[9,198],[11.73,117],[14.5,327],[17.9,199]])
      ]
    }
    const alt=clip==='show2'
    return [
      key(t,[[0,1.16],[2.7,1.32],[4.87,.99],[5.4,1.01],[7.16,1.38],[8.5,1.34],[10.7,1.11],[13.32,alt?1.74:2.02],[15.2,alt?2.14:1.92],[18,.96],[20.98,1.13]]),
      key(t,[[0,18],[2.8,-6],[4.96,0],[6.9,24],[8.41,17],[10.7,-2],[12.3,alt?49:-26],[15.6,alt?-48:40],[17.91,-8],[20.9,0]]),
      key(t,[[0,83],[2.85,42],[4.88,207],[5.3,204],[7.05,32],[8.54,36],[10.7,136],[13.32,alt?274:127],[15.35,alt?114:342],[17.9,219],[20.97,112]])
    ]
  }
  const rnd=noise(429)
  const dust=Array.from({length:38},()=>[rnd()*820-435,rnd()*1520-486,.45+rnd()*2,rnd()*PI*2])
  return (clip,seconds,mouth=0)=>{
    const still=clip==='silent'||clip==='product'
    const t=seconds+(clip==='product'?7:clip.startsWith('show')?10:0)
    const [z,x,y]=lens(t,clip)
    g.lineCap=g.lineJoin='round'
    const far=1+(z-1)*.54
    at(360,640,0,far)
    g.translate(-x*.68,-y*.78)
    g.drawImage(room,-620,-600)
    end()
    at(360,640,0,z)
    g.translate(-x,-y)
    if(still)display(t)
    else model(t,mouth)
    for(const [xx,yy,r,phase] of dust){
      dot(xx+18*sin(t*.7+phase),yy-6*t+7*sin(t+phase),r,r,'rgba(255,248,190,'+(.35+.29*sin(t+phase))+')')
    }
    end()
    const halo=rad(18,93+67*sin(.59*t),560,'#ffefae3f','#ffe0990f','#ffdda100')
    rect(0,0,720,1280,halo)
    g.drawImage(flecks,0,0)
    return frame
  }
}

