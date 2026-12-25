"""Mean photo colour of walls, roofs and flat ground by compass direction. Usage: python3 measure_light.py scratch_folder (needs numpy, pillow)"""
import sys,json,numpy as np; from PIL import Image
O=sys.argv[1]; rows=[]
for i,x,z in json.load(open(O+'/meta.json')):
  t=np.fromfile(f'{O}/{i}.f32',np.float32).reshape(-1,8); im=np.asarray(Image.open(f'{O}/{i}.jpg').convert('RGB'),np.float32)/255; h,w,_=im.shape
  c=im[np.clip((t[:,5]*h).astype(int),0,h-1),np.clip((t[:,4]*w).astype(int),0,w-1)]; lin=np.where(c<=.04045,c/12.92,((c+.055)/1.055)**2.4)
  rows.append(np.c_[t[:,:4],lin,np.full(len(t),x)])
a=np.concatenate(rows); a=a[(a[:,4:7].sum(1)>.004)&(a[:,3]>.01)]; print(a.shape)
L=np.log(np.maximum(a[:,4:7],.002)); az=(np.degrees(np.arctan2(a[:,0],-a[:,2]))+360)%360
for nm,sel in (('wall',abs(a[:,1])<.35),('roof',(a[:,1]>.45)&(a[:,1]<.9)),('flat',a[:,1]>.95)):
  print(nm)
  for k in range(12 if nm!='flat' else 1):
    m=sel&(az>=k*30)&(az<k*30+30) if nm!='flat' else sel; wt=a[m,3]; print(k*30+15,m.sum(),np.exp((L[m]*wt[:,None]).sum(0)/wt.sum()).round(3))
np.save(O+'/a.npy',a)
