import json, sys, uuid
from PIL import Image, ImageDraw, ImageFont
OUT = sys.argv[1]; PREV = sys.argv[2]
# n8n sticky colours 1..7
COL = {1:'#FFF5D6',2:'#FFE3E0',3:'#E6F6EC',4:'#E3F0FF',5:'#F1E6FF',6:'#FDE7F3',7:'#EEEEEE'}

def build(name, zones, nodes, edges, note):
    out=[]; byname={}
    for (title, body, x, y, w, h, c) in zones:
        out.append({"parameters":{"content":f"## {title}\n{body}","height":h,"width":w,"color":c},
                    "id":str(uuid.uuid5(uuid.NAMESPACE_URL,name+title)),"name":"Zone · "+title,
                    "type":"n8n-nodes-base.stickyNote","typeVersion":1,"position":[x,y]})
    out.append({"parameters":{"content":note,"height":210,"width":560,"color":7},"id":str(uuid.uuid5(uuid.NAMESPACE_URL,name+'readme')),
                "name":"Read me","type":"n8n-nodes-base.stickyNote","typeVersion":1,"position":[-40,-340]})
    for (label, x, y) in nodes:
        n={"parameters":{},"id":str(uuid.uuid5(uuid.NAMESPACE_URL,name+label)),"name":label,
           "type":"n8n-nodes-base.noOp","typeVersion":1,"position":[x,y]}
        out.append(n); byname[label]=n
    conn={}
    for a,b in edges:
        assert a in byname and b in byname,(a,b)
        conn.setdefault(a,{"main":[[]]})["main"][0].append({"node":b,"type":"main","index":0})
    wf={"name":name,"nodes":out,"connections":conn,"active":False,
        "settings":{"executionOrder":"v1"},"tags":[],"meta":{"templateCredsSetupCompleted":True}}
    return wf

def preview(wf, path, title):
    pos=[n["position"] for n in wf["nodes"]]
    xs=[p[0] for p in pos]; ys=[p[1] for p in pos]
    minx=min(xs)-60; miny=min(ys)-60
    maxx=max(n["position"][0]+n["parameters"].get("width",200) for n in wf["nodes"])+60
    maxy=max(n["position"][1]+n["parameters"].get("height",120) for n in wf["nodes"])+60
    S=0.75
    W=int((maxx-minx)*S); H=int((maxy-miny)*S)+70
    im=Image.new("RGB",(W,H),"#F6F6F8"); d=ImageDraw.Draw(im)
    def f(sz,b=False):
        return ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans%s.ttf"%("-Bold" if b else ""),sz)
    for gx in range(0,W,20):
        for gy in range(70,H,20): d.point((gx,gy),fill="#DADADF")
    d.text((20,20),title,fill="#111",font=f(26,True))
    T=lambda x,y:((x-minx)*S,(y-miny)*S+70)
    for n in wf["nodes"]:
        if n["type"].endswith("stickyNote"):
            p=n["parameters"]; x,y=T(*n["position"])
            d.rounded_rectangle([x,y,x+p["width"]*S,y+p["height"]*S],8,fill=COL[p["color"]],outline="#C9C9CF")
            lines=p["content"].split("\n")
            d.text((x+12,y+10),lines[0].lstrip("# "),fill="#222",font=f(17,True))
            yy=y+36
            for ln in lines[1:]:
                cur=""
                for w_ in ln.split():
                    t=(cur+" "+w_).strip()
                    if d.textlength(t,font=f(12))>p["width"]*S-24: d.text((x+12,yy),cur,fill="#444",font=f(12)); yy+=16; cur=w_
                    else: cur=t
                d.text((x+12,yy),cur,fill="#444",font=f(12)); yy+=17
    centers={}
    for n in wf["nodes"]:
        if n["type"].endswith("noOp"):
            x,y=T(*n["position"]); centers[n["name"]]=(x,y)
    for a,v in wf["connections"].items():
        for c in v["main"][0]:
            (x1,y1),(x2,y2)=centers[a],centers[c["node"]]
            sx,sy=x1+75,y1+30; ex,ey=x2,y2+30
            k=max(40,(ex-sx)*0.45)
            pts=[]
            for i in range(41):
                t=i/40
                bx=(1-t)**3*sx+3*(1-t)**2*t*(sx+k)+3*(1-t)*t**2*(ex-k)+t**3*ex
                by=(1-t)**3*sy+3*(1-t)**2*t*sy+3*(1-t)*t**2*ey+t**3*ey
                pts.append((bx,by))
            d.line(pts,fill="#8A8A99",width=2,joint="curve")
            d.polygon([(ex,ey),(ex-8,ey-5),(ex-8,ey+5)],fill="#8A8A99")
    for name,(x,y) in centers.items():
        d.rounded_rectangle([x,y,x+75,y+60],10,fill="white",outline="#7C3AED",width=2)
        d.ellipse([x+30,y+22,x+45,y+37],outline="#7C3AED",width=2)
        # label under node, wrapped
        words=name.split(); line=""; ly=y+66
        for w_ in words:
            t=(line+" "+w_).strip()
            if d.textlength(t,font=f(12))>150: d.text((x+37-d.textlength(line,font=f(12))/2,ly),line,fill="#222",font=f(12)); ly+=15; line=w_
            else: line=t
        d.text((x+37-d.textlength(line,font=f(12))/2,ly),line,fill="#222",font=f(12))
    im.save(path)

# ---------- 1. Backend automation ----------
X=[0,320,640,960,1280]
zones=[
 ("Triggers","What starts work: timers, webhooks, the job queue",-40,-120,280,1440,4),
 ("Supabase Edge Functions","Server code; checks secrets and signatures",260,-120,620,1440,5),
 ("Database (Postgres)","RLS + security definer RPCs; money only via RPCs",900,-120,300,1440,3),
 ("Workers & n8n","Render: AI agents, media worker, n8n",1220,-120,300,1440,1),
 ("Results","What people and systems get",1540,-120,300,1440,2),
]
nodes=[
 ("pg_cron every 5 min",0,40),("pg_cron every minute",0,200),("Stripe webhook",0,360),("Clerk webhook",0,520),
 ("LiveKit webhook",0,680),("Didit webhook",0,840),("GitHub nightly backup",0,1000),
 ("health-check",320,40),("edge-cache-sync",320,200),("stripe-webhook",320,360),("payments-reconcile",600,360),
 ("clerk-webhook",320,520),("livekit-webhook",320,680),("didit-webhook",320,840),("push-send",600,680),
 ("internal_credit_payment()",960,360),("profiles & roles",960,520),("rooms & streams",960,680),
 ("ai_jobs queue",960,840),("automation views (read-only)",960,1000),("ai_actions proposals",960,200),
 ("AI agents (LangGraph + Claude)",1280,840),("media worker (ffmpeg)",1280,680),("n8n workflows",1280,1000),
 ("Owner email / WhatsApp alerts",1600,40),("Cloudflare D1 cache",1600,200),("Coins in wallet",1600,360),
 ("Push notifications",1600,520),("HLS video in R2",1600,680),("Owner approves in Admin",1600,840),
 ("Daily report & reminders",1600,1000),("Database dump in R2",1600,1160),
]
edges=[("pg_cron every 5 min","health-check"),("health-check","Owner email / WhatsApp alerts"),("health-check","ai_actions proposals"),
 ("pg_cron every minute","edge-cache-sync"),("edge-cache-sync","Cloudflare D1 cache"),
 ("Stripe webhook","stripe-webhook"),("stripe-webhook","internal_credit_payment()"),("payments-reconcile","internal_credit_payment()"),
 ("internal_credit_payment()","Coins in wallet"),("Clerk webhook","clerk-webhook"),("clerk-webhook","profiles & roles"),
 ("LiveKit webhook","livekit-webhook"),("livekit-webhook","rooms & streams"),("livekit-webhook","push-send"),("push-send","Push notifications"),
 ("rooms & streams","media worker (ffmpeg)"),("media worker (ffmpeg)","HLS video in R2"),
 ("Didit webhook","didit-webhook"),("didit-webhook","profiles & roles"),
 ("ai_jobs queue","AI agents (LangGraph + Claude)"),("AI agents (LangGraph + Claude)","ai_actions proposals"),("ai_actions proposals","Owner approves in Admin"),
 ("automation views (read-only)","n8n workflows"),("n8n workflows","Daily report & reminders"),("n8n workflows","Owner email / WhatsApp alerts"),
 ("GitHub nightly backup","Database dump in R2")]
wf1=build("Zynalive · Backend automation map",zones,nodes,edges,
 "## Diagram only\nEvery step here is a 'No operation' node: importing or running this changes nothing.\nLeft to right: what starts work → server code → database → workers → results.\nMoney is credited only by internal_credit_payment() with data Stripe returned.")

# ---------- 2. App ----------
zones2=[
 ("People's devices","Android APK · iPhone · zynalive.com (Vercel)",-40,-120,280,1180,4),
 ("App screens","Expo Router; each screen loads on open",260,-120,300,1180,5),
 ("Sign-in & checks","Clerk (app) · Supabase Auth + 2FA (staff) · Didit face/ID",580,-120,300,1180,1),
 ("Backend","Supabase (all data + money); Cloudflare Worker + R2 live, D1 still empty",900,-120,620,1180,3),
 ("Outside services","Video, payments, stores",1540,-120,300,1180,2),
]
nodes2=[
 ("Android APK",0,40),("iPhone app",0,240),("Website zynalive.com",0,440),("Admin / agency / reseller / owner portals",0,640),
 ("Home & Events",320,40),("Live room & Party",320,240),("Messages",320,440),("Wallet & gifts",320,640),("Me & profile",320,840),
 ("Clerk sign-in",640,140),("Didit face check",640,440),("Supabase-Auth staff sign-in + 2FA",640,680),
 ("Supabase REST + RPCs",960,40),("Realtime (chat, gifts)",960,240),("livekit-token",960,440),("coins-checkout",960,560),
 ("Storage uploads",960,840),("Cloudflare Worker API (zynalive-api)",1280,140),("D1 (created, not yet populated)",1280,440),("R2 media / backups / downloads",1280,740),
 ("LiveKit video",1600,240),("Stripe Checkout",1600,560),("Google Play billing",1600,960),
]
edges2=[("Android APK","Home & Events"),("iPhone app","Live room & Party"),("Website zynalive.com","Home & Events"),("Admin / agency / reseller / owner portals","Supabase-Auth staff sign-in + 2FA"),
 ("Home & Events","Clerk sign-in"),("Live room & Party","Clerk sign-in"),("Messages","Clerk sign-in"),("Wallet & gifts","Clerk sign-in"),("Me & profile","Didit face check"),
 ("Clerk sign-in","Supabase REST + RPCs"),("Clerk sign-in","Realtime (chat, gifts)"),("Clerk sign-in","livekit-token"),("Clerk sign-in","coins-checkout"),
 ("Clerk sign-in","Cloudflare Worker API (zynalive-api)"),("Didit face check","Supabase REST + RPCs"),("Me & profile","Storage uploads"),
 ("Supabase-Auth staff sign-in + 2FA","Supabase REST + RPCs"),
 ("Cloudflare Worker API (zynalive-api)","D1 (created, not yet populated)"),("Storage uploads","R2 media / backups / downloads"),
 ("livekit-token","LiveKit video"),("coins-checkout","Stripe Checkout"),("Wallet & gifts","Google Play billing")]
wf2=build("Zynalive · App architecture map",zones2,nodes2,edges2,
 "## Diagram only\nEvery step here is a 'No operation' node: importing or running this changes nothing.\nLeft to right: devices → screens → sign-in → backend → outside services.\nSecrets stay on the server; the app only holds public keys.\nStaff portals (admin/agency/reseller/owner) sign in with Supabase Auth + 2FA, not Clerk.\nD1 exists on Cloudflare but has 0 tables today; uploads already flow to R2. Cloudflare phase 1 is still in progress.")

for wf,fn,title in [(wf1,"10-diagram-backend-automation.json","Zynalive · Backend automation map"),(wf2,"11-diagram-app-architecture.json","Zynalive · App architecture map")]:
    json.dump(wf,open(f"{OUT}/{fn}","w"),indent=1,ensure_ascii=False)
    preview(wf,f"{PREV}/{fn.replace('.json','.png')}",title)
print("ok")
