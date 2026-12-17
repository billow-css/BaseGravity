import re
from PIL import Image

def build_icon(root,res):
    brand=next(line for line in (root/'desktop/park.js').read_text().splitlines() if "find('.brand').innerHTML" in line)
    # Sample the original rectilinear SVG at pixel centres.
    pixels=Image.new('RGBA',(16,16))
    for color,path in re.findall('<path fill="([^"]+)" d="([^"]+)"',brand):
        x=y=0
        edges=[]
        for cmd,args in re.findall('([a-zA-Z])([^a-zA-Z]*)',path):
            nums=list(map(int,re.findall('-?[0-9]+',args)))
            ox,oy=x,y
            if cmd in 'Mm':
                x,y=nums if cmd=='M' else (x+nums[0],y+nums[1])
                start=x,y
                continue
            if cmd in 'Zz': x,y=start
            elif cmd in 'Vv': y=nums[0]+(y if cmd=='v' else 0)
            elif cmd in 'Hh': x=nums[0]+(x if cmd=='h' else 0)
            else: raise ValueError(cmd)
            if x==ox: edges.append((x,min(y,oy),max(y,oy)))
        for j in range(16):
            for i in range(16):
                if sum(i<col and a<=j<b for col,a,b in edges)%2:
                    pixels.paste(color,(i,j,i+1,j+1))
    assert pixels.getbbox()==(1,1,15,15)
    sizes=[pixels.resize((n,n),Image.Resampling.NEAREST) for n in (16,32,64,128,256,512,1024)]
    sizes[-1].save(res/'Gravity.icns',append_images=sizes[:-1])
