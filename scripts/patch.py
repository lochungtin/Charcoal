import sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter
s=sys.argv[1]; F=ImageFont.truetype("C:/Windows/Fonts/consola.ttf",16)
P={"large":(100,{(29,28):'#%%*""""*%#*',(30,27):'*"  @@   @@ *+',(31,28):'#%%%%%%%%%#*+',
                 (27,48):'=*#%%%%%%%',(28,46):'=*" @@   @@  __#',(29,46):'+**%%%%%%%%%',(30,47):'*++++++****'}),
   "medium":(75,{(22,20):'*" @@  @@ *+',(23,21):'#%%%%%%%%#*',
                 (20,37):':+#',(21,35):'* @@  @@ __#',(22,35):'+*#%%%%%',(23,37):'*+++++*'}),
   "small":(50,{(14,13):'* @  @ *',(15,13):'#%%%%%#+',(13,23):':=*#',(14,23):'* @  @ *',(15,24):'*#*##%'})}
x=0; o=Image.new("RGB",(2085,1390),(90,90,90))
for n,(c,p) in P.items():
    L=[list(l.ljust(c)) for l in open(f"{s}/k{n}.txt").read().split("\n")[:-1]]
    for (r,k),t in p.items(): L[r][k:k+len(t)]=list(t)
    assert all(len(l)==c for l in L)
    L=["".join(l).rstrip() for l in L]; open(f"{s}/K{n}.txt","w",newline="\n").write("\n".join(L)+"\n")
    m=Image.new("RGB",(c*9,len(L)*20),(13,17,23)); d=ImageDraw.Draw(m)
    for y,l in enumerate(L): d.text((0,y*20+2),l,(230,237,243),font=F)
    m.save(f"{s}/K{n}.png"); o.paste(m,(x,0)); 
    if n!="large":
        z=m.filter(ImageFilter.GaussianBlur(4)).point(lambda v:min(255,int(v*1.9))); z=z.resize((z.width//2,z.height//2)); o.paste(z,(x+(60 if n=="medium" else 100),1390-z.height+ (0)) if n=="small" else (x+500 if False else x,1060))
    x+=c*9+20
o.save(s+"/cmp.png")
