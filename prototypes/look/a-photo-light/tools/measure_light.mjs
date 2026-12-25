// Which way was the sun when the city was photographed? Writes triangles and photos of bundled tiles for measure_light.py.
// Usage: node measure_light.mjs repo_folder scratch_folder
import { readFile, writeFile, mkdir } from 'node:fs/promises'; import { gunzipSync } from 'node:zlib'; import { createRequire } from 'node:module'; import vm from 'node:vm';
const R=process.argv[2], O=process.argv[3]; await mkdir(O,{recursive:true});
const require=createRequire(import.meta.url), box={module:{exports:{}},exports:{},require,__dirname:'.',__filename:'draco.js',process,console,performance,WebAssembly,TextDecoder};
vm.runInNewContext(await readFile(R+'/node_modules/three/examples/jsm/libs/draco/draco_decoder.js','utf8')+';module.exports = DracoDecoderModule;',box); const D=await box.module.exports({});
const T=JSON.parse(gunzipSync(await readFile(R+'/public/data/photo/tree.json.gz'))), info=JSON.parse(await readFile(R+'/public/data/city.json')), {center,scale}=info;
const leaf=T.bundled.filter(i=>T.nodes[i][5].length===0||!T.nodes[i][5].some(c=>T.bundled.includes(c))).filter(i=>Math.max(...T.nodes[i][1])<45);
const meta=[]; let k=0;
for(const i of leaf){ if(k++>=260)break; const f=await readFile(`${R}/public/data/photo/tiles/${i}.tile`), n=f.readUInt32LE(0), data=f.subarray(4,4+n);
 const b=new D.DecoderBuffer(), d=new D.Decoder(), m=new D.Mesh(); b.Init(new Int8Array(data),data.length); if(!d.DecodeBufferToMesh(b,m).ok())continue;
 const get=(t)=>{const v=new D.DracoFloat32Array(); d.GetAttributeFloatForAllPoints(m,d.GetAttribute(m,d.GetAttributeId(m,t)),v); return v;}; const p=get(D.POSITION),uv=get(D.TEX_COORD), face=new D.DracoInt32Array(), out=new Float32Array(m.num_faces()*8);
 const c=T.nodes[i][0];
 for(let q=0;q<m.num_faces();q++){d.GetFaceFromMesh(m,q,face); const V=[0,1,2].map(j=>{const a=face.GetValue(j);return [p.GetValue(a*3)*scale,p.GetValue(a*3+2),-p.GetValue(a*3+1)*scale,uv.GetValue(a*2),uv.GetValue(a*2+1)]});
  const [A,B,C]=V,u=[0,1,2].map(j=>B[j]-A[j]),v=[0,1,2].map(j=>C[j]-A[j]),N=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]],l=Math.hypot(...N)||1;
  out.set([N[0]/l,N[1]/l,N[2]/l,l/2,(A[3]+B[3]+C[3])/3,(A[4]+B[4]+C[4])/3,(A[1]+B[1]+C[1])/3+c[2]-184,0],q*8);}
 await writeFile(`${O}/${i}.f32`,Buffer.from(out.buffer)); await writeFile(`${O}/${i}.jpg`,f.subarray(4+n)); meta.push([i,(c[0]-center.x)*scale,(center.y-c[1])*scale]);
 for(const o of [p,uv,face,m,d,b])D.destroy(o);}
await writeFile(O+'/meta.json',JSON.stringify(meta)); console.log(meta.length, leaf.length);
