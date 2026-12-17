import cv2,json,pathlib
ROOT=pathlib.Path(__file__).resolve().parent
from reportlab.pdfgen import canvas
from reportlab.lib.units import mm
from reportlab.lib.pagesizes import letter
D=cv2.aruco.getPredefinedDictionary(cv2.aruco.DICT_APRILTAG_36h11)
bits=[]
for i in range(27):
    m=cv2.aruco.generateImageMarker(D,i,8); bits.append(''.join('1' if v else '0' for v in m.ravel()))
json.dump(bits,open(ROOT/'src/bits.json','w'))
W,H=letter; c=canvas.Canvas(str(ROOT/'lego-bin-test-tags.pdf'),pagesize=letter)
c.setTitle('Bin test tags 0 to 26'); cw,ch,tag=64*mm,78*mm,50*mm; mod=tag/8
x0=(W-3*cw)/2
for p in range(3):
    c.setFillGray(0); c.setFont('Helvetica-Bold',13); c.drawString(x0,H-13*mm,f'Bin test tags {p*9} to {p*9+8}')
    c.setFont('Helvetica',10); c.drawRightString(x0+3*cw,H-13*mm,f'AprilTag 36h11, 50 mm. Page {p+1} of 3')
    c.setFont('Helvetica',10); c.drawString(x0,H-18*mm,'Print at 100% (not "fit to page"). Keep the white edge when cutting.')
    top=H-22*mm
    for k in range(9):
        i=p*9+k; x=x0+(k%3)*cw; y=top-(k//3+1)*ch
        c.setStrokeGray(.75); c.setLineWidth(.4); c.setDash(2,2); c.rect(x,y,cw,ch); c.setDash()
        tx=x+(cw-tag)/2; ty=y+ch-7*mm-tag
        c.setFillGray(0); c.rect(tx,ty,tag,tag,stroke=0,fill=1); c.setFillGray(1)
        for r in range(8):
            s=0
            while s<8:
                if bits[i][r*8+s]=='1':
                    e=s
                    while e<8 and bits[i][r*8+e]=='1': e+=1
                    c.rect(tx+s*mod,ty+tag-(r+1)*mod,(e-s)*mod,mod*1.004,stroke=0,fill=1); s=e
                else: s+=1
        c.setFillGray(0); c.setFont('Helvetica-Bold',26); c.drawCentredString(x+cw/2,y+5*mm,str(i))
    y=13*mm; c.setStrokeGray(0); c.setLineWidth(.8); c.line(x0,y,x0+100*mm,y)
    for t in range(11): c.line(x0+t*10*mm,y,x0+t*10*mm,y+(4 if t%5==0 else 2.5)*mm)
    c.setFont('Helvetica',10); c.drawString(x0+104*mm,y+.5*mm,'This line should measure 100 mm')
    c.showPage()
c.save()
