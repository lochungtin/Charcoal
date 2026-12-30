import sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter
s=sys.argv[1]; F=ImageFont.truetype("C:/Windows/Fonts/consola.ttf",16)
EYES={"large":['*"  @@   @@ *+','=*" @@   @@  __#'],"medium":['*" @@  @@ *+','* @@  @@ __#'],"small":['* @  @ *']}
def soft(n,ch):
    t=open(f"{s}/prev3/ascii-{n}.md",encoding="ascii").read()
    for e in EYES[n]:
        assert t.count(e)==(2 if n=="small" else 1),(n,e,t.count(e)); t=t.replace(e,e.replace("@",ch))
    return t
def img(t):
    L=t.split("\n")[1:-2]; m=Image.new("RGB",(max(map(len,L))*9,len(L)*20),(13,17,23)); d=ImageDraw.Draw(m)
    for y,l in enumerate(L): d.text((0,y*20+2),l,(230,237,243),font=F)
    return m
if __name__=="__main__":
    o=Image.new("RGB",(4*560+60,1000),(90,90,90))
    for k,c in enumerate("@%#*"):
        m=img(soft("large",c)); o.paste(m.crop((180,340,740,640)),(k*580,0))
        z=m.filter(ImageFilter.GaussianBlur(3)).point(lambda v:min(255,int(v*1.7))).crop((130,220,740,720)); o.paste(z.resize((420,344)),(k*580+70,310))
        o.paste(img(soft("small",c)).crop((80,80,450,400)),(k*580+90,670))
    o.save(s+"/cmp.png")
