#!/usr/bin/env python3
"""Build city.json from an Overpass Turbo GeoJSON export.

Usage:
    python3 tools/build_city.py <export.geojson> <out city.json> [--coast]

    --coast   start the initial route near the beach (used once for Viña del Mar)

Output format: docs/design.md §4.3. Query: tools/overpass/<city>.overpassql.
Requires: numpy. Comments inside are still partly in Spanish (prototype); they get translated in Phase 1.
"""
import json, math, heapq, random, collections, sys
random.seed(5)
d=json.load(open(sys.argv[1])); fs=d['features']; dst=sys.argv[2]
# centre from building centroids
cs=[]
for f in fs:
    if 'building' in f['properties'] and f['geometry']['type']=='Polygon':
        r=f['geometry']['coordinates'][0]; cs.append((sum(p[0] for p in r)/len(r), sum(p[1] for p in r)/len(r)))
cs.sort(); lon0=sorted(c[0] for c in cs)[len(cs)//2]; lat0=sorted(c[1] for c in cs)[len(cs)//2]
kx=math.cos(math.radians(lat0))*111320; kz=110540
P=lambda c:(round((c[0]-lon0)*kx,1), round(-(c[1]-lat0)*kz,1))
RAD=1500
near=lambda p: math.hypot(*p)<RAD
DRIVE={'motorway':16,'trunk':14,'primary':13,'secondary':11,'tertiary':10,'primary_link':8,'secondary_link':8,'unclassified':8,'residential':8,'living_street':6,'service':5}
FOOT={'footway':3,'pedestrian':8,'path':2,'steps':3}
tk=[]
def tkind(p):
    g=(str(p.get('genus') or p.get('species') or p.get('taxon') or '')).split(' ')[0].lower(); lt=p.get('leaf_type','')
    if g in ('jacaranda','paulownia'): return 0
    if g in ('jubaea','phoenix','washingtonia','trachycarpus','syagrus','butia','cordyline','yucca') or lt=='palm': return 1
    if g=='platanus': return 2
    if g in ('pinus','cedrus','cupressus','araucaria','sequoia','abies','picea','thuja','podocarpus') or lt=='needleleaved': return 3
    if g: return 4
    return -1
roads=[];foot=[];blds=[];parks=[];water=[];rivers=[];trees=[];signals=[];cross=[];pois=[];lamps=[];beach=[]
POI_COL={'restaurant':0,'fast_food':0,'cafe':1,'pub':2,'bar':2,'nightclub':2,'pharmacy':3,'bank':4,'atm':4,'bureau_de_change':4}
for f in fs:
    p=f['properties'];g=f['geometry'];t=g['type']
    if t=='Point':
        q=P(g['coordinates'])
        if not near(q): continue
        if p.get('natural')=='tree': trees.append(q); tk.append(tkind(p))
        elif p.get('highway')=='traffic_signals': signals.append(q)
        elif p.get('highway')=='crossing':
            # tipo: 0 con semáforo (dos líneas + línea de detención), 1 cebra, 2 marcado sin semáforo (dos líneas), 3 sin marcar, -1 desconocido
            cr=p.get('crossing'); mk=p.get('crossing:markings')
            if cr=='traffic_signals' or p.get('crossing:signals')=='yes': ct=0
            elif cr=='zebra' or mk=='zebra' or p.get('crossing_ref')=='zebra': ct=1
            elif cr=='unmarked' or mk=='no': ct=3
            elif cr in ('marked','uncontrolled') or mk: ct=2
            else: ct=-1
            cross.append((q,ct))
        elif p.get('highway')=='street_lamp': lamps.append(q)
        elif 'shop' in p: pois.append([q,5,p.get('name','')])
        elif 'amenity' in p and p['amenity'] in POI_COL: pois.append([q,POI_COL[p['amenity']],p.get('name','')])
        continue
    if t=='LineString':
        pts=[P(c) for c in g['coordinates']]
        if not any(near(q) for q in pts): continue
        h=p.get('highway')
        if p.get('tunnel') in ('yes','culvert') and h in DRIVE: continue
        if h in DRIVE:
            ow=1 if (p.get('oneway') in ('yes','1','true') or h in ('motorway','motorway_link') or p.get('junction')=='roundabout') else 0
            try: ln=int(str(p.get('lanes','')).split(';')[0])
            except: ln=0
            if ln<=0: ln={'motorway':3,'trunk':3,'primary':2 if ow else 4,'secondary':2,'tertiary':2,'primary_link':1,'secondary_link':1,'motorway_link':1}.get(h,1 if ow else 2)
            w=round(ln*3.3+0.8,1) if 'lanes' in p else DRIVE[h]
            try: ms=int(str(p.get('maxspeed','')).split(';')[0].split(' ')[0])
            except: ms={'motorway':100,'motorway_link':60,'trunk':80,'trunk_link':60,'living_street':20,'service':20}.get(h,50)
            # veredas por lado: 0 no hay, 1 generarla, 2 ya existe dibujada aparte (footway=sidewalk)
            dflt=0 if h in ('service','motorway','motorway_link','trunk','trunk_link') else 1
            def swv(v): return {'no':0,'none':0,'yes':1,'separate':2}.get(v)
            sl=sr=dflt; sw_=p.get('sidewalk')
            if sw_=='both': sl=sr=1
            elif sw_ in ('no','none'): sl=sr=0
            elif sw_=='separate': sl=sr=2
            elif sw_=='left': sl,sr=1,0
            elif sw_=='right': sl,sr=0,1
            for k_,v_ in ((p.get('sidewalk:both'),'b'),(p.get('sidewalk:left'),'l'),(p.get('sidewalk:right'),'r')):
                if swv(k_) is None: continue
                if v_ in 'bl': sl=swv(k_)
                if v_ in 'br': sr=swv(k_)
            roads.append({'t':h,'n':p.get('name',''),'w':w,'pts':pts,'ln':ln,'ow':ow,'ms':ms,'br':1 if p.get('bridge') in ('yes','viaduct') else 0,'sl':sl,'sr':sr})
        elif h in FOOT:
            if p.get('tunnel') in ('yes','culvert') or p.get('layer','0') in ('-1','-2','-3'): continue
            foot.append([FOOT[h],pts,1 if p.get('bridge') in ('yes','viaduct','boardwalk') else 0,1 if p.get('footway') in ('sidewalk','crossing') and p.get('footway')=='sidewalk' else 0])
        elif p.get('waterway') in ('river','stream','canal'):
            if p.get('tunnel') in ('yes','culvert') or str(p.get('layer','0')).startswith('-'): continue  # canales bajo tierra: no se ven
            rivers.append([{'river':36,'canal':11,'stream':4}[p['waterway']],pts,{'river':5,'canal':3.5,'stream':1.5}[p['waterway']]])
        elif p.get('natural')=='tree_row': trees.extend(pts); tk.extend([tkind(p)]*len(pts))
        continue
    rings=[g['coordinates'][0]] if t=='Polygon' else [q[0] for q in g['coordinates']]
    for r in rings:
        pts=[P(c) for c in r][:-1]
        if len(pts)<3: continue
        cx=sum(q[0] for q in pts)/len(pts); cz=sum(q[1] for q in pts)/len(pts)
        if not near((cx,cz)): continue
        a=abs(sum(pts[i][0]*pts[i-1][1]-pts[i-1][0]*pts[i][1] for i in range(len(pts))))/2
        if 'building' in p:
            if a<12: continue
            h=None
            try:
                if 'height' in p: h=float(str(p['height']).replace('m','').strip())
            except: pass
            if h is None and 'building:levels' in p:
                try: h=float(p['building:levels'])*3.2+1
                except: pass
            bt=str(p.get('building','yes'))
            HOUSE=('house','detached','semidetached_house','terrace','bungalow','residential','garage','garages','shed','hut')
            OFFICE=('office','commercial','retail','hotel','bank','supermarket','mall')
            CIVIC=('university','school','college','hospital','public','civic','government','church','cathedral','chapel','kindergarten','train_station','museum')
            if bt=='apartments': kind=1
            elif bt in OFFICE: kind=2
            elif bt in CIVIC: kind=3
            elif bt in HOUSE: kind=0
            else: kind=4
            if h is None:
                h={0:random.uniform(5,7.5),1:random.uniform(14,36),2:random.uniform(18,48),3:random.uniform(9,18),4:random.uniform(7,16)}[kind]
            if kind==4: kind=0 if h<9 else (1 if h<45 else 2)
            if kind==0 and h>12: kind=1
            blds.append([round(h,1),pts,kind])
        elif p.get('natural')=='water' or 'water' in p:
            if p.get('water') not in ('river','canal'): water.append(pts)  # ríos y canales se dibujan como cauce hundido
        elif p.get('natural')=='beach': beach.append(pts)
        elif p.get('leisure') in ('park','garden','playground') or p.get('place')=='square' or p.get('landuse') in ('grass','recreation_ground','village_green') or p.get('natural') in ('wood','scrub'):
            parks.append([0 if p.get('natural') in ('wood','scrub') else 1, pts])
        elif p.get('leisure')=='pitch': parks.append([2,pts])
# ---- route over main roads ----
key=lambda q:(round(q[0]),round(q[1]))
G=collections.defaultdict(list); EN={}; ER={}
for i_,r_ in enumerate(roads): r_['idx']=i_
for r in roads:
    if r['t'] not in ('primary','secondary','tertiary','trunk','primary_link','secondary_link'): continue
    for a,b in zip(r['pts'],r['pts'][1:]):
        if not (near(a) and near(b)): continue
        w=math.dist(a,b); G[key(a)].append((key(b),w)); G[key(b)]; (None if r['ow'] else G[key(b)].append((key(a),w))); EN[(key(a),key(b))]=EN[(key(b),key(a))]=r['n']; ER[(key(a),key(b))]=ER[(key(b),key(a))]=r['idx']
def dij(s):
    D={s:0};prev={};pq=[(0,s)]
    while pq:
        dd,u=heapq.heappop(pq)
        if dd>D[u]:continue
        for v,w in G[u]:
            nd=dd+w
            if nd<D.get(v,1e18): D[v]=nd;prev[v]=u;heapq.heappush(pq,(nd,v))
    return D,prev
best=None
for s0 in list(G)[::max(1,len(G)//30)]:
    D,_=dij(s0); a=max(D,key=D.get); D2,prev=dij(a); b=max(D2,key=D2.get)
    if best is None or D2[b]>best[0]: best=(D2[b],a,b,prev)
L,a,b,prev=best
if '--coast' in sys.argv and beach:
    bc=[(sum(q[0] for q in p_)/len(p_),sum(q[1] for q in p_)/len(p_)) for p_ in beach]
    a=min(G,key=lambda n:min(math.hypot(n[0]-c[0],n[1]-c[1]) for c in bc))
    D2,prev=dij(a); b=max(D2,key=D2.get); L=D2[b]
path=[b]
while path[-1]!=a: path.append(prev[path[-1]])
path.reverse()  # recorrer en el sentido de las vías (a → b)
pts=[];pn=[];pr=[]
for q,r_ in zip(path,path[1:]):
    n=max(1,int(math.dist(q,r_)/2))
    for i in range(n): pts.append((q[0]+(r_[0]-q[0])*i/n,q[1]+(r_[1]-q[1])*i/n)); pn.append(EN.get((q,r_),'')); pr.append(ER.get((q,r_),-1))
pts.append(path[-1]); pn.append(pn[-1]); pr.append(pr[-1])
for _ in range(3):
    pts=[pts[0]]+[tuple(sum(q[k] for q in pts[max(0,i-6):i+7])/len(pts[max(0,i-6):i+7]) for k in (0,1)) for i in range(1,len(pts)-1)]+[pts[-1]]
runs=[]
for i,n in enumerate(pn):
    if not runs or runs[-1][1]!=n: runs.append([i,n])
names=[]
for k,(i,n) in enumerate(runs):
    end=runs[k+1][0] if k+1<len(runs) else len(pn)
    if end-i<15 and names: continue
    if not names or names[-1][1]!=n: names.append([i,n])
# ---- orientation of point features from nearest drivable segment ----
segs=[(a,b,r['w'],r['ow']) for r in roads for a,b in zip(r['pts'],r['pts'][1:])]
grid=collections.defaultdict(list)
for s_ in segs:
    for q in (s_[0],s_[1],((s_[0][0]+s_[1][0])/2,(s_[0][1]+s_[1][1])/2)): grid[(int(q[0]//40),int(q[1]//40))].append(s_)
def nearest(q):
    best=(1e9,None)
    gx,gz=int(q[0]//40),int(q[1]//40)
    for dx in (-1,0,1):
        for dz in (-1,0,1):
            for (a,b,w,ow_) in grid[(gx+dx,gz+dz)]:
                ax,ay=a;bx,by=b;ddx,ddy=bx-ax,by-ay;L2=ddx*ddx+ddy*ddy or 1
                t=max(0,min(1,((q[0]-ax)*ddx+(q[1]-ay)*ddy)/L2)); dd=math.hypot(q[0]-ax-t*ddx,q[1]-ay-t*ddy)
                if dd<best[0]: best=(dd,(math.atan2(ddy,ddx),w,(ax+t*ddx,ay+t*ddy))); nearest.ow=ow_
    return best
def ang(q):
    dd,info=nearest(q); return info
cross_o=[]
for q,ct in cross:
    info=ang(q)
    if not info: continue
    if ct<0: ct=0 if any(math.hypot(q[0]-s_[0],q[1]-s_[1])<25 for s_ in signals) else 2
    if ct==3: continue
    cross_o.append([q[0],q[1],round(info[0],3),info[1],ct,nearest.ow])
sig_o=[]
for q in signals:
    info=ang(q)
    if not info: continue
    a_,w,foot_=info; random.choice((-1,1))  # (se mantiene la llamada para no cambiar el azar del resto)
    # punto sobre el eje de la calle, ángulo de la calle (sentido de la vía), ancho y si es de un sentido
    sig_o.append([round(foot_[0],1),round(foot_[1],1),round(a_,3),w,nearest.ow])
poi_o=[]
for q,c,n in pois:
    info=ang(q)
    if not info: continue
    a_,w,fp=info
    vx,vz=q[0]-fp[0],q[1]-fp[1]; dd=math.hypot(vx,vz) or 1
    o=min(dd, w/2+3.5)
    poi_o.append([round(fp[0]+vx/dd*o,1),round(fp[1]+vz/dd*o,1),round(a_,3),c])
# ---- distancia al borde de los cauces (río y canales abiertos) ----
rgrid=collections.defaultdict(list)
for w_,pp,_d in rivers:
    for i in range(len(pp)-1):
        a_,b_=pp[i],pp[i+1]
        for t in range(0,11):
            q=(a_[0]+(b_[0]-a_[0])*t/10,a_[1]+(b_[1]-a_[1])*t/10); rgrid[(int(q[0]//40),int(q[1]//40))].append((a_,b_,w_))
def riv(x,z):
    best=1e9; gx,gz=int(x//40),int(z//40)
    for dx in (-1,0,1):
        for dz in (-1,0,1):
            for a_,b_,w_ in rgrid.get((gx+dx,gz+dz),()):
                vx,vz=b_[0]-a_[0],b_[1]-a_[1]; L=vx*vx+vz*vz or 1; t=max(0,min(1,((x-a_[0])*vx+(z-a_[1])*vz)/L))
                best=min(best,math.hypot(x-a_[0]-vx*t,z-a_[1]-vz*t)-w_/2)
    return best
# ---- filler buildings along route, avoiding roads, parks, water ----
cent=[(sum(q[0] for q in b_[1])/len(b_[1]),sum(q[1] for q in b_[1])/len(b_[1]),max(math.dist((sum(q[0] for q in b_[1])/len(b_[1]),sum(q[1] for q in b_[1])/len(b_[1])),q) for q in b_[1])) for b_ in blds]
def inpoly(x,y,P_):
    c=False
    for i in range(len(P_)):
        (xi,yi),(xj,yj)=P_[i],P_[i-1]
        if (yi>y)!=(yj>y) and x<(xj-xi)*(y-yi)/(yj-yi)+xi: c=not c
    return c
fill=0
for i in range(0,len(pts)-3,7):
    x,z=pts[i]; x2,z2=pts[i+3]; hh=math.atan2(z2-z,x2-x)
    for side in (-1,1):
        for off in (16,34):
            w=random.uniform(9,16); dp=random.uniform(9,16)
            cx=x-math.sin(hh)*(off+dp/2)*side; cz=z+math.cos(hh)*(off+dp/2)*side; rr=math.hypot(w,dp)/2
            dd,_=nearest((cx,cz))
            if dd<rr+6: continue
            if any(math.hypot(cx-c[0],cz-c[1])<rr+c[2] for c in cent): continue
            if any(inpoly(cx,cz,pk[1]) for pk in parks) or any(inpoly(cx,cz,wt) for wt in water) or riv(cx,cz)<rr+3: continue
            ca,sa=math.cos(hh),math.sin(hh)
            corners=[(cx+ca*u-sa*v,cz+sa*u+ca*v) for u,v in ((-w/2,-dp/2),(w/2,-dp/2),(w/2,dp/2),(-w/2,dp/2))]
            hh_=random.choice([random.uniform(10,22),random.uniform(25,55)]); blds.append([round(hh_,1),[(round(a_,1),round(b_,1)) for a_,b_ in corners],1 if hh_<30 else random.choice((1,2))]); cent.append((cx,cz,rr)); fill+=1
# trees inside parks without mapped trees
extra=0
for kind,pk in parks:
    if kind==2: continue
    xs=[q[0] for q in pk]; zs=[q[1] for q in pk]
    area=abs(sum(pk[i][0]*pk[i-1][1]-pk[i-1][0]*pk[i][1] for i in range(len(pk))))/2
    have=sum(1 for t_ in trees if min(xs)<=t_[0]<=max(xs) and min(zs)<=t_[1]<=max(zs) and inpoly(t_[0],t_[1],pk))
    want=int(area/180)-have
    tries=0
    while want>0 and tries<want*6:
        tries+=1; x=random.uniform(min(xs),max(xs)); z=random.uniform(min(zs),max(zs))
        if inpoly(x,z,pk) and riv(x,z)>2: trees.append((round(x,1),round(z,1))); want-=1; extra+=1
# keep only shop signs that sit against a real building facade
bgrid=collections.defaultdict(list)
for bi,b_ in enumerate(blds):
    pp=b_[1]
    for i in range(len(pp)):
        a_=pp[i-1]; c_=pp[i]
        for q in (a_,c_,((a_[0]+c_[0])/2,(a_[1]+c_[1])/2)): bgrid[(int(q[0]//30),int(q[1]//30))].append((a_,c_))
def edge_near(q):
    best=(1e9,None); gx,gz=int(q[0]//30),int(q[1]//30)
    for dx in (-1,0,1):
        for dz in (-1,0,1):
            for (a_,c_) in bgrid[(gx+dx,gz+dz)]:
                ax,ay=a_;bx,by=c_;ddx,ddy=bx-ax,by-ay;L2=ddx*ddx+ddy*ddy or 1
                t=max(0.15,min(0.85,((q[0]-ax)*ddx+(q[1]-ay)*ddy)/L2)); px_,py_=ax+t*ddx,ay+t*ddy
                dd=math.hypot(q[0]-px_,q[1]-py_)
                if dd<best[0]: best=(dd,(px_,py_,math.atan2(ddy,ddx)))
    return best
before=len(poi_o); snapped=[]
for q in poi_o:
    dd,info=edge_near((q[0],q[1]))
    if info and dd<14:
        px_,py_,ea=info
        # push 0.4 m off the wall, toward the street side (where the sign position came from)
        nx,nz=-math.sin(ea),math.cos(ea)
        if (q[0]-px_)*nx+(q[1]-py_)*nz<0: nx,nz=-nx,-nz
        snapped.append([round(px_+nx*0.4,1),round(py_+nz*0.4,1),round(ea,3),q[3]])
poi_o=snapped
print('pois kept',len(poi_o),'of',before)
fl=lambda P_:[c for q in P_ for c in (round(q[0],1),round(q[1],1))]
SN={}
keep=[i for i,t_ in enumerate(trees) if riv(t_[0],t_[1])>1]
tk=tk+[-1]*(len(trees)-len(tk)); trees=[trees[i] for i in keep]; tk=[tk[i] for i in keep]
# ---- veredas generadas a ambos lados de las calles, cortadas donde cruzan otra calzada o el cauce ----
sgrid=collections.defaultdict(list)
for ri,r in enumerate(roads):
    pp=r['pts']
    for i in range(len(pp)-1):
        a_,b_=pp[i],pp[i+1]; n=int(math.dist(a_,b_)//10)+1
        for k in range(n+1): q=(a_[0]+(b_[0]-a_[0])*k/n,a_[1]+(b_[1]-a_[1])*k/n); sgrid[(int(q[0]//20),int(q[1]//20))].append((a_,b_,r['w'],ri))
def on_road(x,z,own):
    gx,gz=int(x//20),int(z//20)
    for dx in (-1,0,1):
        for dz in (-1,0,1):
            for a_,b_,w_,ri in sgrid.get((gx+dx,gz+dz),()):
                if ri==own: continue
                vx,vz=b_[0]-a_[0],b_[1]-a_[1]; L=vx*vx+vz*vz or 1; t=max(0,min(1,((x-a_[0])*vx+(z-a_[1])*vz)/L))
                if math.hypot(x-a_[0]-vx*t,z-a_[1]-vz*t)<w_/2+0.4: return True
    return False
def offset(pp,o):
    out=[]
    for i,q in enumerate(pp):
        a_=pp[max(0,i-1)]; b_=pp[min(len(pp)-1,i+1)]; dx,dz=b_[0]-a_[0],b_[1]-a_[1]; l=math.hypot(dx,dz) or 1
        out.append((q[0]-dz/l*o,q[1]+dx/l*o))
    return out
fgrid=collections.defaultdict(list)
for w_,pp,b_,s_ in foot:
    for i in range(len(pp)-1):
        a_,c_=pp[i],pp[i+1]; n=int(math.dist(a_,c_)//10)+1
        if on_road((a_[0]+c_[0])/2,(a_[1]+c_[1])/2,-1): continue  # vereda mapeada que queda dentro de una calle (ancho aproximado): no cuenta
        for k in range(n+1): q=(a_[0]+(c_[0]-a_[0])*k/n,a_[1]+(c_[1]-a_[1])*k/n); fgrid[(int(q[0]//20),int(q[1]//20))].append((a_,c_))
def near_foot(x,z,r_):
    gx,gz=int(x//20),int(z//20)
    for dx in (-1,0,1):
        for dz in (-1,0,1):
            for a_,b_ in fgrid.get((gx+dx,gz+dz),()):
                vx,vz=b_[0]-a_[0],b_[1]-a_[1]; L=vx*vx+vz*vz or 1; t=max(0,min(1,((x-a_[0])*vx+(z-a_[1])*vz)/L))
                if math.hypot(x-a_[0]-vx*t,z-a_[1]-vz*t)<r_: return True
    return False
walks=[]
thin=lambda R_: R_[::4]+([R_[-1]] if (len(R_)-1)%4 else [])
for ri,r in enumerate(roads):
    if r['br']: continue
    sw=3.5 if r['t'] in ('primary','secondary','tertiary','primary_link','secondary_link') else 2.6
    for side,flag in ((-1,r['sl']),(1,r['sr'])):
        if flag==0: continue  # 'separate': se genera igual, pero solo donde no hay una vereda mapeada cerca
        line=offset(r['pts'],side*(r['w']/2+sw/2))
        # remuestrear cada 1,5 m y quedarse con los tramos libres
        dense=[]
        for i in range(len(line)-1):
            a_,b_=line[i],line[i+1]; n=max(1,int(math.dist(a_,b_)/1.5))
            for k in range(n): dense.append((a_[0]+(b_[0]-a_[0])*k/n,a_[1]+(b_[1]-a_[1])*k/n))
        dense.append(line[-1])
        run=[]
        for q in dense:
            if math.hypot(*q)<RAD+200 and not on_road(q[0],q[1],ri) and riv(q[0],q[1])>0 and not near_foot(q[0],q[1],sw/2+2.5): run.append(q)
            else:
                if len(run)>=3: walks.append([sw,fl(thin(run))])
                run=[]
        if len(run)>=3: walks.append([sw,fl(thin(run))])
out={'route':fl(pts),'names':names,
 'roads':[[r['w'],fl(r['pts']),SN.setdefault(r['n'],len(SN)),r['ln'],r['ow'],1 if r['t'] in ('primary','secondary','tertiary','trunk','primary_link','secondary_link') else 0,r['ms'],r['br']] for r in roads],'routeRoad':pr,'streetNames':None,'foot':[[w,fl(p_),b_,s_] for w,p_,b_,s_ in foot],'walks':walks,
 'blds':[[b_[0],fl(b_[1]),b_[2]] for b_ in blds],'parks':[[k,fl(p_)] for k,p_ in parks],'water':[fl(p_) for p_ in water],
 'beach':[fl(p_) for p_ in beach],'rivers':[[w,fl(p_),d_] for w,p_,d_ in rivers],
 'trees':fl(trees),'treeKind':[ (k if k>=0 else (2 if (int(abs(t_[0]*7.3+t_[1]*3.1))%5)<2 else 4)) for k,t_ in zip(tk+[-1]*(len(trees)-len(tk)),trees)],'signals':sig_o,'cross':cross_o,'pois':poi_o,'lamps':fl(lamps)}
out['streetNames']=[k for k,_ in sorted(SN.items(),key=lambda kv:kv[1])]
json.dump(out,open(dst,'w'),separators=(',',':'),ensure_ascii=False)
print('route',round(L),'m', names)
print({k:(len(v) if isinstance(v,list) else 0) for k,v in out.items()}, 'fill',fill,'extra trees',extra)
