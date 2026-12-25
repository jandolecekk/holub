import numpy as np
def load(path):
  b=open(path,'rb').read(); i=b.index(b'\n\n')+2; j=b.index(b'\n',i); dims=b[i:j].split(); h,w=int(dims[1]),int(dims[3]); a=np.frombuffer(b,np.uint8)[j+1:]
  out=np.zeros((h,4,w),np.uint8); p=0; raw=a.tobytes()
  for y in range(h):
    p+=4
    for c in range(4):
      x=0
      while x<w:
        n=raw[p]
        if n>128: out[y,c,x:x+n-128]=raw[p+1]; x+=n-128; p+=2
        else: out[y,c,x:x+n]=a[p+1:p+1+n]; x+=n; p+=1+n
  e=out[:,3,:].astype(np.float32); s=np.ldexp(1.0,(e.astype(int)-136))*(e>0)
  return (out[:,:3,:].astype(np.float32)*s[:,None,:]).transpose(0,2,1).astype(np.float32)
