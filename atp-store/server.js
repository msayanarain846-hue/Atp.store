import crypto from 'node:crypto';
import express from 'express';
import { MongoClient } from 'mongodb';
const {MONGODB_URI,ADMIN_PASSWORD}=process.env,SEC=process.env.SECRET||ADMIN_PASSWORD||'';
if(!MONGODB_URI||!ADMIN_PASSWORD){console.error('Set MONGODB_URI and ADMIN_PASSWORD');process.exit(1)}
const app=express();app.use(express.json({limit:'2mb'}));app.set('trust proxy',1);
const sign=t=>crypto.createHmac('sha256',SEC).update(String(t)).digest('hex');
const eq=(a,b)=>{const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&crypto.timingSafeEqual(x,y)};
let fails={};setInterval(()=>fails={},15*60*1000).unref();
let db;const C=n=>db.collection(n),COLS=['products','sales','expenses','orders','settings','payments'];
app.post('/api/login',(q,r)=>{if((fails[q.ip]||0)>=10)return r.status(429).json({error:'Too many attempts. Try later.'});
  if(eq(sign(String(q.body.password||'')),sign(ADMIN_PASSWORD))){const e=Date.now()+7*864e5;return r.json({token:e+'.'+sign(e)})}
  fails[q.ip]=(fails[q.ip]||0)+1;r.status(401).json({error:'Wrong password'})});
const auth=(q,r,n)=>{const[e,s]=String(q.headers.authorization||'').replace('Bearer ','').split('.');
  if(e&&s&&+e>Date.now()&&eq(sign(e),s))return n();r.status(401).json({error:'Unauthorized'})};
app.get('/api/shop',async(q,r)=>{const[s,p]=await Promise.all([C('settings').findOne({_id:'main'}),C('products').find({qty:{$gt:0}},{projection:{cost:0,added:0,code:0}}).toArray()]);
  const{wa,phone,addr,name,tag,hero,logo,color,pay}=s||{};r.json({settings:{wa,phone,addr,name,tag,hero,logo,color,pay},products:p})});
app.post('/api/orders',async(q,r)=>{const{name,phone,note,items}=q.body||{};
  if(!name||!phone||!Array.isArray(items)||!items.length||items.length>30)return r.status(400).json({error:'Please fill your name, phone and cart.'});
  let total=0;const out=[];for(const i of items){const p=await C('products').findOne({_id:String(i.pid)}),n=Math.floor(+i.qty);
    if(!p||!(n>0)||n>p.qty)return r.status(400).json({error:'Not enough stock: '+(p?p.name:'item')});out.push({pid:p._id,name:p.name,price:p.price,qty:n});total+=p.price*n}
  const id='o'+Date.now();await C('orders').insertOne({_id:id,id,name:String(name).slice(0,80),phone:String(phone).slice(0,30),note:String(note||'').slice(0,300),items:out,total,status:'new',ts:Date.now()});r.json({ok:true,id})});
app.get('/api/track',async(q,r)=>{const o=await C('orders').findOne({_id:String(q.query.id||'').trim()}),d=s=>String(s||'').replace(/\D/g,'');
  if(!o||!d(q.query.phone)||d(o.phone)!==d(q.query.phone))return r.status(404).json({error:'Order not found. Check the order number and phone.'});r.json({status:o.status,items:o.items,total:o.total,ts:o.ts})});
app.get('/api/admin/all',auth,async(q,r)=>{const o={};for(const c of COLS)o[c]=await C(c).find().toArray();o.settings=o.settings[0]||{};r.json(o)});
app.put('/api/admin/:c/:id',auth,async(q,r)=>{if(!COLS.includes(q.params.c))return r.sendStatus(404);const d={...q.body,id:q.params.id};delete d._id;
  await C(q.params.c).replaceOne({_id:q.params.id},d,{upsert:true});r.json({ok:true})});
app.delete('/api/admin/:c/:id',auth,async(q,r)=>{if(!COLS.includes(q.params.c))return r.sendStatus(404);await C(q.params.c).deleteOne({_id:q.params.id});r.json({ok:true})});
app.post('/api/admin/sale',auth,async(q,r)=>{const{items,total,cust,oid,paid}=q.body||{};if(!Array.isArray(items)||!items.length)return r.status(400).json({error:'Empty cart'});
  const done=[];for(const i of items){const n=Math.floor(+i.qty),p=await C('products').findOneAndUpdate({_id:i.id,qty:{$gte:n}},{$inc:{qty:-n}});
    if(!p){for(const d of done)await C('products').updateOne({_id:d.id},{$inc:{qty:d.qty}});return r.status(400).json({error:'Not enough stock for '+(i.name||i.id)})}
    done.push({id:i.id,name:p.name,qty:n,price:+i.price,cost:p.cost||0})}
  const id='s'+Date.now(),s={_id:id,id,ts:Date.now(),cust:String(cust||''),total:+total||done.reduce((a,x)=>a+x.price*x.qty,0),paid:(paid===undefined||paid===null||paid==='')?undefined:Math.max(0,+paid),items:done};
  await C('sales').insertOne(s);if(oid)await C('orders').updateOne({_id:oid},{$set:{status:'done'}});r.json(s)});
app.use(express.static('public'));
MongoClient.connect(MONGODB_URI).then(c=>{db=c.db('atp');app.listen(process.env.PORT||3000,()=>console.log('ATP.store running'))}).catch(e=>{console.error(e.message);process.exit(1)});
