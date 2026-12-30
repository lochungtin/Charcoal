import sys, numpy as np, cv2
s=sys.argv[1]; f=cv2.imread(s+"/nopole.png").astype(np.float32)/255
lum=.5*f[...,2]+.4*f[...,1]+.1*f[...,0]; h,w=lum.shape
P=lambda a:np.array(a,np.int32)
def blank(): return np.zeros((h,w),np.uint8)
eyes=[dict(c=(258,532),a=(58,25),ang=0,up=[(213,541),(235,526),(252,516),(275,515),(292,521),(303,537)],lo=[(290,541),(270,542),(250,542),(230,542)],iris=((270,527),(12,14))),
      dict(c=(430,503),a=(58,24),ang=-9,up=[(384,520),(390,508),(402,497),(418,490),(440,489),(460,490),(479,491)],lo=[(455,500),(440,506),(425,512),(408,515)],iris=((419,501),(12,12)))]
tone=np.zeros((h,w),np.float32); reg=tone.copy()
for e in eyes:
    m=blank(); cv2.ellipse(m,e["c"],e["a"],e["ang"],0,360,255,-1); r=cv2.GaussianBlur(m.astype(np.float32)/255,(0,0),4)
    v=lum[m>0]; d,sk=np.percentile(v,[12,65]); x=np.clip((lum-d)/(sk-d),0,1)
    t=.62+.26*x                                   # lids / skin around the eye: lifted
    op=blank(); cv2.fillPoly(op,[P(e["up"]+e["lo"])],255); t[op>0]=1.0      # whites
    ir=blank(); cv2.ellipse(ir,*e["iris"],0,0,360,255,-1); t[(ir>0)&(op>0)]=0
    la=blank(); cv2.polylines(la,[P(e["up"])],False,255,5); t[la>0]=0
    t=cv2.GaussianBlur(t,(0,0),.8); tone=np.where(r>reg,t,tone); reg=np.maximum(reg,r)
cv2.imwrite(s+"/eyetone.png",np.uint8(np.clip(tone,0,1)*255)); cv2.imwrite(s+"/eyereg.png",np.uint8(reg*255))
