import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import express from "express";
import { connectMongo,databaseName } from "./database.js";
import { listFields,listPipeline,statisticsPipeline,visibleComments } from "./queries.js";

const client = await connectMongo();
const database = client.db(databaseName);
const posts = database.collection("posts");
const users = database.collection("users");
const categories = database.collection("categories");
const app = express();
app.disable("x-powered-by");
app.use(express.json({limit:"32kb"}));
app.use((req,res,next)=>{
  res.set("X-Content-Type-Options","nosniff");
  res.set("Content-Security-Policy","default-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  if(req.path.startsWith("/api/")) res.set("Cache-Control","no-store");
  next();
});

const cache = new Map();
let revision = 0;
function invalidateCache() {
  revision++;
  cache.clear();
}
async function cached(res,key,load) {
  const hit=cache.get(key);
  if(hit && hit.expires>Date.now()) {
    res.set("X-Cache","HIT").json(hit.data);
    return;
  }
  const started=revision;
  const data=await load();
  if(started===revision) {
    if(cache.size>=100) cache.delete(cache.keys().next().value);
    cache.set(key,{data,expires:Date.now()+30000});
  }
  res.set("X-Cache","MISS").json(data);
}

function fail(status,message) {
  throw Object.assign(new Error(message),{status});
}
function field(value,name,limit) {
  if(typeof value!=="string" || !value.trim() || value.trim().length>limit)
    fail(400,name+" — вкажи текст від 1 до "+limit+" символів.");
  return value.trim();
}
function optionalText(value,limit) {
  if(value===undefined || value==="") return "";
  return field(value,"Параметр",limit);
}
function tagList(values,required=true) {
  if(!Array.isArray(values) || values.length>8 || (required && !values.length))
    fail(400,"Вкажи від 1 до 8 тегів.");
  return [...new Set(values.map(value=>field(value,"Тег",40).toLocaleLowerCase("uk-UA")))];
}
function integer(value,fallback,min,max) {
  const n=value===undefined?fallback:Number(value);
  if((value!==undefined && (typeof value!=="string" || !/^\d+$/.test(value))) ||
      !Number.isInteger(n) || n<min || n>max) fail(400,"Некоректний номер сторінки або розмір вибірки.");
  return n;
}
function coordinate(value,min,max) {
  const n=typeof value==="number"?value:typeof value==="string" && value.trim()?Number(value):NaN;
  if(!Number.isFinite(n) || n<min || n>max) fail(400,"Перевір координати та радіус пошуку.");
  return n;
}
async function actor(req,roles) {
  const id=req.get("X-Demo-User");
  if(!id || id.length>96) fail(401,"Вибери навчальний профіль.");
  const profile=await users.findOne({_id:id});
  if(!profile) fail(401,"Навчальний профіль не знайдено.");
  if(roles && !roles.includes(profile.role)) fail(403,"Дія недоступна для цієї ролі.");
  return profile;
}
async function authorAccess(req) {
  const me=await actor(req,["author","admin"]);
  const post=await posts.findOne({_id:req.params.id},{projection:{authorId:1,version:1,history:1}});
  if(!post) fail(404,"Допис не знайдено.");
  if(me.role!=="admin" && me._id!==post.authorId) fail(403,"Редагувати допис може його автор або адміністратор.");
  return {me,post};
}
async function postFields(body={}) {
  const title=field(body.title,"Назва",160);
  const content=field(body.content,"Текст",6000);
  const excerpt=field(body.excerpt || content.slice(0,180),"Короткий опис",300);
  const categoryId=field(body.categoryId,"Категорія",96);
  if(!await categories.findOne({_id:categoryId})) fail(400,"Такої категорії немає.");
  const tags=tagList(body.tags);
  const location=body.location===null || body.location===undefined ? null : {
    type:"Point",coordinates:[coordinate(body.location.longitude,-180,180),coordinate(body.location.latitude,-90,90)]
  };
  const place=body.place ? field(body.place,"Місце",80) : null;
  return {title,content,excerpt,categoryId,tags,location,place};
}
function updated(res,result,status=200,body={ok:true}) {
  if(!result.matchedCount) fail(404,"Запис не знайдено.");
  invalidateCache();
  res.status(status).json(body);
}

app.get("/api/health",async (req,res)=>{
  await database.command({ping:1});
  res.json({ok:true,database:database.databaseName});
});
app.get("/api/users",async (req,res)=>res.json(await users.find().sort({_id:1}).toArray()));
app.get("/api/categories",async (req,res)=>res.json(await categories.find().sort({name:1}).toArray()));
app.get("/api/posts",async (req,res)=>{
  const query=optionalText(req.query.q,120);
  const category=optionalText(req.query.category,96);
  const tagText=optionalText(req.query.tags,330);
  const tags=tagList(tagText?tagText.split(","):[],false).sort();
  const sort=req.query.sort || "latest";
  if(!["latest","popular"].includes(sort)) fail(400,"Невідоме сортування.");
  const page=integer(req.query.page,1,1,1000);
  const size=integer(req.query.size,8,1,30);
  const options={query,category,tags,sort,page,size};
  await cached(res,"posts "+JSON.stringify(options),async ()=>{
    const [result]=await posts.aggregate(listPipeline(options)).toArray();
    const total=result.total[0]?.value || 0;
    return {items:result.items,page,size,total,pages:Math.max(1,Math.ceil(total/size))};
  });
});

app.get("/api/posts/nearby", async (req,res)=>{
  const longitude=coordinate(req.query.longitude,-180,180);
  const latitude=coordinate(req.query.latitude,-90,90);
  const radius=coordinate(req.query.radius || "50",1,500);
  const result=await posts.aggregate([
    {$geoNear:{near:{type:"Point",coordinates:[longitude,latitude]},distanceField:"distance",
      maxDistance:radius*1000,spherical:true}},
    {$limit:20},{$project:{...listFields,distanceKm:{$round:[{$divide:["$distance",1000]},2]}}}
  ]).toArray();
  res.json({items:result});
});
app.get("/api/posts/:id",async (req,res)=>{
  const post=await posts.findOne({_id:req.params.id},{
    projection:{notifications:0,history:0}
  });
  if(!post) fail(404,"Допис не знайдено.");
  post.comments=visibleComments(post.comments);
  res.json(post);
});
app.post("/api/posts",async (req,res)=>{
  const user=await actor(req,["author","admin"]);
  const data=await postFields(req.body);
  const now=new Date(), id=randomUUID();
  await posts.insertOne({_id:id,...data,authorId:user._id,authorName:user.name,createdAt:now,
    updatedAt:now,views:0,version:1,votes:[],comments:[],history:[],notifications:[]});
  invalidateCache();
  res.location("/api/posts/"+id).status(201).json({_id:id});
});
app.patch("/api/posts/:id",async (req,res)=>{
  const {me,post}=await authorAccess(req);
  const version=req.body?.version;
  if(!Number.isInteger(version) || version<1) fail(400,"Потрібен чинний номер версії.");
  if(post.history.length>=100) fail(409,"Досягнуто ліміт історії редагувань.");
  const data=await postFields(req.body);
  const result=await posts.updateOne({_id:post._id,version},[{$set:{
    history:{$concatArrays:["$history",[{
      version:"$version",title:"$title",content:"$content",excerpt:"$excerpt",categoryId:"$categoryId",
      tags:"$tags",location:{$ifNull:["$location",null]},place:{$ifNull:["$place",null]},updatedAt:"$updatedAt",editorId:me._id
    }]]},
    ...Object.fromEntries(Object.entries(data).map(([key,value])=>[key,{$literal:value}])),
    updatedAt:"$$NOW",version:{$add:["$version",1]}
  }}]);
  if(!result.matchedCount) fail(409,"Допис уже змінено. Онови сторінку.");
  updated(res,result,200,{version:version+1});
});
app.delete("/api/posts/:id",async (req,res)=>{
  const {post}=await authorAccess(req);
  await posts.deleteOne({_id:post._id});
  invalidateCache();
  res.status(204).end();
});
app.get("/api/posts/:id/history",async (req,res)=>{
  const {post}=await authorAccess(req);
  res.json({version:post.version,history:post.history});
});
app.post("/api/posts/:id/views",async (req,res)=>{
  updated(res,await posts.updateOne({_id:req.params.id},{$inc:{views:1}}));
});
app.put("/api/posts/:id/vote",async (req,res)=>{
  const user=await actor(req);
  const value=req.body?.value;
  if(![-1,0,1].includes(value)) fail(400,"Оцінка має бути -1, 0 або 1.");
  const result=await posts.updateOne({_id:req.params.id},[{$set:{
    votes:{$concatArrays:[{$filter:{input:"$votes",as:"vote",cond:{$ne:["$$vote.userId",user._id]}}},
      value?[{userId:user._id,value}]:[]]}
  }}]);
  updated(res,result);
});
app.post("/api/posts/:id/comments",async (req,res)=>{
  const user=await actor(req);
  const text=field(req.body?.text,"Коментар",1000);
  const parentId=req.body?.parentId ? field(req.body.parentId,"Батьківський коментар",96) : null;
  const id=randomUUID(), now=new Date();
  const post=await posts.findOne({_id:req.params.id},{projection:{authorId:1,comments:1}});
  if(!post) fail(404,"Допис не знайдено.");
  if(post.comments.length>=250) fail(409,"У дописі вже 250 коментарів.");
  if(parentId) {
    function contains(nodes) { return nodes.some(node=>node.id===parentId || contains(node.replies)); }
    if(!contains(visibleComments(post.comments))) fail(400,"Відповідь доступна для схваленого коментаря.");
  }
  const filter={_id:post._id,"comments.249":{$exists:false}};
  if(parentId) filter.comments={$elemMatch:{id:parentId,status:"approved"}};
  const push={comments:{id,parentId,text,authorId:user._id,authorName:user.name,
    status:"pending",createdAt:now}};
  if(user._id!==post.authorId) push.notifications={id:randomUUID(),commentId:id,actorName:user.name,createdAt:now,read:false};
  const result=await posts.updateOne(filter,{$push:push});
  if(!result.matchedCount) fail(409,"Коментар не додано. Онови допис.");
  updated(res,result,201,{id,status:"pending"});
});

app.get("/api/moderation",async (req,res)=>{
  await actor(req,["admin"]);
  res.json(await posts.aggregate([
    {$match:{"comments.status":"pending"}},{$unwind:"$comments"},{$match:{"comments.status":"pending"}},
    {$sort:{"comments.createdAt":-1,"comments.id":1}},{$limit:100},
    {$project:{_id:0,postId:"$_id",title:1,comment:"$comments"}}
  ]).toArray());
});
app.patch("/api/posts/:id/comments/:commentId",async (req,res)=>{
  await actor(req,["admin"]);
  const status=req.body?.status;
  if(!["approved","rejected"].includes(status)) fail(400,"Вибери схвалення або відхилення.");
  const filter={_id:req.params.id,comments:{$elemMatch:{id:req.params.commentId,status:"pending"}}};
  updated(res,await posts.updateOne(filter,{$set:{"comments.$.status":status}}));
});

app.get("/api/notifications",async (req,res)=>{
  const user=await actor(req,["author","admin"]);
  res.json(await posts.aggregate([
    {$match:{authorId:user._id,"notifications.0":{$exists:true}}},{$unwind:"$notifications"},
    {$sort:{"notifications.createdAt":-1,"notifications.id":1}},{$limit:100},
    {$project:{_id:0,postId:"$_id",title:1,notification:"$notifications"}}
  ]).toArray());
});
app.patch("/api/posts/:id/notifications/:notificationId",async (req,res)=>{
  const user=await actor(req,["author","admin"]);
  updated(res,await posts.updateOne({_id:req.params.id,authorId:user._id,"notifications.id":req.params.notificationId},
    {$set:{"notifications.$.read":true}}));
});
app.get("/api/statistics",async (req,res)=>{
  await cached(res,"statistics",async ()=>{
    const [result]=await posts.aggregate(statisticsPipeline).toArray();
    return {...result,totals:result.totals[0] || {posts:0,views:0,comments:0,averageComments:0}};
  });
});

app.use(express.static(fileURLToPath(new URL("../public/",import.meta.url))));
app.use((req,res)=>res.status(404).json({error:"Сторінку не знайдено."}));
app.use((err,req,res,next)=>{
  if(res.headersSent) return next(err);
  const known=Number.isInteger(err.status) && err.status>=400 && err.status<500;
  if(!known) console.error(err);
  res.status(known?err.status:500).json({error:known?err.message:"Не вдалося виконати дію."});
});

const server=app.listen(Number(process.env.PORT || 3000),"127.0.0.1",()=>{
  console.log("Блог працює на http://127.0.0.1:"+server.address().port+" · MongoDB: "+database.databaseName);
});
for(const signal of ["SIGINT","SIGTERM"]) {
  process.once(signal,()=>server.close(()=>client.close()));
}
