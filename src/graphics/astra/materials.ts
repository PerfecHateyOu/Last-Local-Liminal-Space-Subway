import { paintCarLabel, paintLedSign, paintRouteStrip } from '../trainSigns';
import * as T from 'three'

/** The 13 G stops, in ride order. Index 0 of STOPS is a blank. */

function canvas(width: number, height: number, paint: (c: CanvasRenderingContext2D) => void) {
  const surface = document.createElement('canvas')
  surface.width = width
  surface.height = height
  const c = surface.getContext('2d')!
  paint(c)
  const texture = new T.CanvasTexture(surface)
  texture.colorSpace = T.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

function noise(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

let cachedFloorTex: T.CanvasTexture | null = null
let cachedBrushedTex: T.CanvasTexture | null = null
let cachedGlassTex: T.CanvasTexture | null = null

export function environmentMap() {
  const tex = canvas(768, 384, c => {
    const grad = c.createLinearGradient(0, 0, 0, 384)
    for (const [p, col] of [[0,'#b9bcb7'],[.2,'#e6e7d8'],[.32,'#958f7e'],[.42,'#686556'],[.48,'#252b2c'],[.51,'#88877b'],[.56,'#373d3c'],[.68,'#c48c45'],[.72,'#55524a'],[1,'#30352f']] as const) grad.addColorStop(p,col)
    c.fillStyle = grad
    c.fillRect(0,0,768,384)
    for (let i=0;i<8;i++) {
      c.fillStyle='#fafbec'
      c.fillRect(i*96+6,83,78,10)
      c.fillStyle='#e5e8df'
      c.fillRect(i*96+8,97,73,3)
      c.fillStyle='#1d2626'
      c.fillRect(i*96+8,154,70,44)
      c.fillStyle='#b7b6a8'
      c.fillRect(i*96+80,122,5,114)
    }
  })
  tex.mapping = T.EquirectangularReflectionMapping
  return tex
}

export function floorMaterial() {
  if (!cachedFloorTex) {
    cachedFloorTex = canvas(256, 256, c => {
      const size = 256
      const rnd = noise(64819)
      const img = typeof c.createImageData === 'function' ? c.createImageData(size, size) : null
      if (img) {
        const d = img.data
        for (let i = 0; i < d.length; i += 4) {
          d[i] = 99
          d[i + 1] = 99
          d[i + 2] = 99
          d[i + 3] = 255
        }
        for (let i = 0; i < 12000; i++) {
          const w = rnd() > 0.55 ? 2 : 1
          const h = rnd() > 0.6 ? 2 : 1
          const shade = Math.round(43 + rnd() * 109)
          const x0 = Math.floor(rnd() * (size - w))
          const y0 = Math.floor(rnd() * (size - h))
          for (let dy = 0; dy < h; dy++) {
            for (let dx = 0; dx < w; dx++) {
              const p = ((y0 + dy) * size + (x0 + dx)) * 4
              d[p] = shade
              d[p + 1] = shade
              d[p + 2] = Math.max(0, shade - 2)
            }
          }
        }
        c.putImageData(img, 0, 0)
      } else {
        c.fillStyle = '#636363'
        c.fillRect(0, 0, size, size)
      }
      c.strokeStyle = 'rgba(38,37,35,.44)'
      c.lineWidth = 1
      c.strokeRect(0.5, 0.5, size - 1, size - 1)
    })
    cachedFloorTex.wrapS = cachedFloorTex.wrapT = T.RepeatWrapping
    cachedFloorTex.repeat.set(4, 29)
  }
  return new T.MeshLambertMaterial({ map: cachedFloorTex })
}

export function brushedMaterial(color: T.ColorRepresentation) {
  if (!cachedBrushedTex) {
    cachedBrushedTex = canvas(256, 256, c => {
      c.fillStyle = '#e1e1df'
      c.fillRect(0, 0, 256, 256)
      const rnd = noise(719)
      for (let i = 0; i < 650; i++) {
        c.fillStyle = rnd() > 0.4 ? 'rgba(255,255,255,.22)' : 'rgba(23,25,23,.11)'
        c.fillRect(rnd() * 256, rnd() * 256, 4 + rnd() * 110, 0.5 + rnd() * 0.8)
      }
    })
  }
  return new T.MeshLambertMaterial({ color, map: cachedBrushedTex })
}

export function signTexture(width:number,height:number, fn:(c:CanvasRenderingContext2D)=>void) {
  return new T.MeshBasicMaterial({map:canvas(width,height,fn),toneMapped:true})
}

function ink(c:CanvasRenderingContext2D, str:string, x:number,y:number,size:number,color:string, weight=600){
  c.font=weight+' '+size+'px Arial, Helvetica, sans-serif'
  c.fillStyle=color
  c.fillText(str,x,y)
}
function dot(c:CanvasRenderingContext2D,x:number,y:number,r:number,col:string) {
  c.fillStyle=col
  c.beginPath()
  c.arc(x,y,r,0,Math.PI*2)
  c.fill()
}

export function routeMap() {
  return signTexture(1536, 200, (ctx) => paintRouteStrip(ctx, 1536, 200));
}

export function adPoster(index:number, altered=false) {
  return signTexture(640,240,c=>{
    if(index===0){
      c.fillStyle=altered?'#aa6139':'#cfc8a5'
      c.fillRect(0,0,640,240)
      c.fillStyle='#143b35'
      c.fillRect(0,0,20,240)
      ink(c,'BROOKLYN BOTANIC GARDEN',39,35,14,'#233d31')
      ink(c,altered?'Stay a while.':'A little room',37,106,52,'#18372c',700)
      ink(c,altered?'Stay here.':'to grow.',37,163,52,'#18372c',700)
      ink(c,'EASTERN PARKWAY  /  BROOKLYN, NY',39,213,13,'#354339',600)
      const rnd=noise(2306)
      for(let j=0;j<9;j++){
        c.save()
        c.translate(465+rnd()*120,250)
        c.rotate((rnd()-.5)*1.2)
        c.strokeStyle='#52603c'
        c.lineWidth=3
        c.beginPath()
        c.moveTo(0,0)
        c.lineTo(0,-225)
        c.stroke()
        for(let k=1;k<10;k++){
          const y=-k*21
          for(const side of [-1,1]){
            c.beginPath()
            c.moveTo(0,y)
            c.quadraticCurveTo(side*23,y-10,side*28,y-39)
            c.quadraticCurveTo(side*6,y-32,0,y)
            c.fillStyle=['#305642','#4d6549','#788156'][j%3]
            c.fill()
          }
        }
        c.restore()
      }
    }else if(index===1){
      c.fillStyle='#ab4b2d'
      c.fillRect(0,0,640,240)
      c.fillStyle='#ecca86'
      c.fillRect(0,0,238,240)
      for(let j=8;j>0;j--) dot(c,120,144,j*12,j%2?'#392f26':'#ebc67f')
      ink(c,'CITY RADIO',260,65,35,'#f6dec0',800)
      ink(c,'Listen',256,135,66,'#f8e6cb',800)
      ink(c,'closely.',256,194,65,'#f8e6cb',800)
    }else if(index===2){
      c.fillStyle='#92b5ba'
      c.fillRect(0,0,640,240)
      c.fillStyle='#394e55'
      c.beginPath()
      c.moveTo(256,240)
      for(let j=0;j<17;j++){
        const x=259+j*25, h=120+Math.sin(j*21)*32
        c.lineTo(x,h)
        c.lineTo(x+19,h)
        c.lineTo(x+19,175)
      }
      c.lineTo(640,240)
      c.fill()
      ink(c,'WEEKEND WALKS',30,38,18,'#344c50')
      ink(c,'Along the',26,111,55,'#1f3a3f',700)
      ink(c,'East River.',26,167,55,'#1f3a3f',700)
      ink(c,'PARKS & RECREATION  •  CITY OF NEW YORK',30,212,13,'#2d454a')
    }else{
      c.fillStyle='#d7cebc'
      c.fillRect(0,0,640,240)
      c.fillStyle='#313b47'
      c.fillRect(0,0,160,240)
      for(let j=1;j<=7;j++){c.strokeStyle='#b4a883';c.lineWidth=2;c.beginPath();c.arc(39,125,21+j*11,0,Math.PI*2);c.stroke()}
      ink(c,'THE FALL SEASON',184,55,21,'#474e58')
      ink(c,'Chamber',178,122,56,'#2f3942',700)
      ink(c,'Music Series',181,176,48,'#2f3942',700)
      ink(c,'THURSDAY EVENINGS   /   8 PM',184,214,15,'#57534b')
    }
    c.strokeStyle = '#f4f1e6'
    c.lineWidth = 4
    c.strokeRect(8, 8, 624, 224)
    c.fillStyle = '#17242c'
    c.fillRect(0, 230, 640, 10)
  })
}

interface LedSignEntry {
  tex: T.CanvasTexture
  ctx: CanvasRenderingContext2D
  text: string
}

const ledRegistry: LedSignEntry[] = []

export function ledSign(text:string){
  const mat=signTexture(672,74,c=>paintLedSign(c,text))
  const tex=mat.map as T.CanvasTexture
  const ctx=(tex.image as HTMLCanvasElement).getContext('2d')!
  ledRegistry.push({tex,ctx,text})
  return mat
}

export function setLedSignText(text:string){
  for(const entry of ledRegistry){
    if(entry.text===text)continue
    paintLedSign(entry.ctx,text)
    entry.text=text
    entry.tex.needsUpdate=true
  }
}

export function label(text: string, kind: 'warning' | 'fleet' | 'route', width: number, height: number) {
  return signTexture(width, height, (ctx) => paintCarLabel(ctx, text, width, height, kind));
}

export function releaseMaterial(material:T.Material){
  for(const value of Object.values(material)){
    if(value instanceof T.Texture)value.dispose()
  }
  material.dispose()
}

export function glassMaterial() {
  if (!cachedGlassTex) {
    cachedGlassTex = canvas(256, 128, c => {
      const surface = c.createLinearGradient(0, 0, 0, 128)
      surface.addColorStop(0, 'rgba(177,192,176,.15)')
      surface.addColorStop(.5, 'rgba(58,76,68,.12)')
      surface.addColorStop(1, 'rgba(168,133,91,.18)')
      c.fillStyle = surface; c.fillRect(0, 0, 256, 128)
      for (const [y, w, opacity] of [[5, 4, .16], [9, 1.5, .12], [41, 2, .1], [60, 1.5, .08]]) {
        c.lineWidth = w
        c.strokeStyle = 'rgba(215,222,207,' + opacity + ')'
        c.beginPath(); c.moveTo(0, y); c.lineTo(256, y + 4.5); c.stroke()
      }
      const rnd = noise(6715)
      for (let i = 0; i < 200; i++) {
        c.fillStyle = 'rgba(201,203,183,' + (rnd() * .10) + ')'
        c.fillRect(rnd() * 256, rnd() * 128, .5 + rnd(), .5 + rnd())
      }
    })
  }
  return new T.MeshBasicMaterial({
    map: cachedGlassTex, color: '#bdc7bb', transparent: true, opacity: 0.72,
    depthWrite: false, side: T.DoubleSide,
  })
}
