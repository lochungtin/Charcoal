import sys
from PIL import Image, ImageFilter
from soft import img
SRC={"large":('*"  @@   @@ *+','=*" @@   @@  __#'),"medium":('*" @@  @@ *+','* @@  @@ __#'),"small":('* @  @ *',)}
OPT={"now":None,
 "A":{"large":('*"--++:.:++-*+','=*"-++:.:++--=+#'),"medium":('*"-++::++-*+','*-++::++-=+#'),"small":('*-+::+-*',)},
 "B":{"large":('*+==**-:-**=*+','=*+=**-:-**==++#'),"medium":('*+=**--**=*+','*=**--**==+#'),"small":('*=*--*=*',)},
 "C":{"large":('*+==##-:-##=*+','=*+=##-:-##==++#'),"medium":('*+=##--##=*+','*=##--##==+#'),"small":('*=#--#=*',)}}
def fill(s,n,o):
    t=open(f"{s}/prev3/ascii-{n}.md",encoding="ascii").read()
    for i,e in enumerate(SRC[n]):
        r=e.replace("@","+") if OPT[o] is None else OPT[o][n][i]
        assert len(r)==len(e),(n,o,r) ; assert t.count(e)==(2 if n=="small" else 1); t=t.replace(e,r)
    return t
if __name__=="__main__":
    s=sys.argv[1]; o=Image.new("RGB",(4*560+60,1230),(90,90,90))
    for k,c in enumerate(OPT):
        m=img(fill(s,"large",c)); o.paste(m.crop((180,380,740,640)),(k*580,0))
        z=m.filter(ImageFilter.GaussianBlur(3)).point(lambda v:min(255,int(v*1.7))).crop((130,220,740,720)); o.paste(z.resize((420,344)),(k*580+70,270))
        o.paste(img(fill(s,"medium",c)).crop((100,240,560,500)),(k*580+50,630))
        o.paste(img(fill(s,"small",c)).crop((80,80,450,400)),(k*580+90,900))
    o.save(s+"/cmp.png")
