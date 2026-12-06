import assert from "node:assert/strict";

const base=process.env.BLOG_URL || "http://127.0.0.1:3000";
const author="user-01",reader="user-11",admin="user-20";
async function send(path,{method="GET",body,user,expected=200}={}) {
  const headers={};
  if(user) headers["X-Demo-User"]=user;
  if(body!==undefined)headers["Content-Type"]="application/json";
  const res=await fetch(base+"/api"+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
  const data=expected===204?null:await res.json();
  assert.equal(res.status,expected,`${method} ${path}: ${JSON.stringify(data)}`);
  return {data,cache:res.headers.get("X-Cache")};
}
const say=(message,value)=>console.log(message+" "+JSON.stringify(value));
const baseline=(await send("/statistics")).data;
assert.ok(baseline.totals.posts>=50 && baseline.totals.comments>=200);
assert.equal((await send("/users")).data.length,20);
assert.equal((await send("/categories")).data.length,10);
assert.equal(baseline.authors.length,10);
say("Level 1: counts and aggregation",{
  ...baseline.totals,topAuthors:baseline.authors.length,categories:baseline.categories.length
});
const l1=(await send("/posts?page=1&size=6")).data;
const l2=(await send("/posts?page=2&size=6")).data;
assert.equal(l1.items.length,6);
assert.equal(l2.items.length,6);
assert.ok(!l2.items.some(p=>l1.items.some(q=>q._id===p._id)));
const filters=(await send("/posts?tags="+encodeURIComponent("документи,індекси"))).data;
assert.ok(filters.total>0);
assert.ok(filters.items.every(p=>p.tags.includes("документи")&&p.tags.includes("індекси")));
const searched=(await send("/posts?q="+encodeURIComponent("агрегація"))).data;
assert.ok(searched.items.some(p=>p.title.includes("Агрегація")));
say("Level 2: paging, multiple tags and full text",{page1:l1.items.length,page2:l2.items.length,multipleTags:filters.total,text:searched.total});
const draft={title:"Перевірка роботи блогу",content:"Перевірка форми й REST API для навчальної роботи.",categoryId:"practice",
  tags:["практика","дані"],place:"Луцьк",location:{latitude:50.7472,longitude:25.3254}};
await send("/posts",{method:"POST",body:draft,user:reader,expected:403});
const created=(await send("/posts",{method:"POST",body:draft,user:author,expected:201})).data._id;
const path="/posts/"+created;
try {
  const cachePath="/posts?size=3&sort=popular";
  assert.equal((await send(cachePath)).cache,"MISS");
  assert.equal((await send(cachePath)).cache,"HIT");
  await send(path+"/views",{method:"POST"});
  assert.equal((await send(path)).data.views,1);
  assert.equal((await send(cachePath)).cache,"MISS");
  await send(path+"/vote",{method:"PUT",body:{value:1},user:reader});
  await send(path+"/vote",{method:"PUT",body:{value:1},user:reader});
  assert.deepEqual((await send(path)).data.votes,[{userId:reader,value:1}]);
  await send(path+"/vote",{method:"PUT",body:{value:-1},user:reader});
  assert.deepEqual((await send(path)).data.votes,[{userId:reader,value:-1}]);
  say("Views, vote and cache",{views:1,vote:-1,cache:["MISS","HIT","MISS after write"]});
  await send(path,{method:"PATCH",user:author,body:{...draft,title:"Оновлена перевірка блогу",version:1}});
  await send(path,{method:"PATCH",user:author,body:{...draft,title:"Застаріле редагування",version:1},expected:409});
  const versions=(await send(path+"/history",{user:author})).data;
  assert.equal(versions.version,2);
  assert.equal(versions.history[0].title,draft.title);
  const geo=(await send("/posts/nearby?latitude=50.7472&longitude=25.3254&radius=50")).data;
  assert.ok(geo.items.some(p=>p._id===created&&p.distanceKm===0));
  say("Level 3: history and geography",{current:versions.version,stored:versions.history[0].version,distanceKm:0});
  const add=async(text,parentId)=> (await send(path+"/comments",{method:"POST",user:reader,body:{text,parentId},expected:201})).data.id;
  const moderate=(id,status)=>send(path+"/comments/"+id,{method:"PATCH",user:admin,body:{status}});
  const first=await add("Перший коментар.",null);
  assert.equal((await send(path)).data.comments.length,0);
  assert.ok((await send("/moderation",{user:admin})).data.some(row=>row.comment.id===first));
  await send(path+"/comments/"+first,{method:"PATCH",user:reader,body:{status:"approved"},expected:403});
  await moderate(first,"approved");
  const second=await add("Вкладена відповідь.",first);
  await moderate(second,"approved");
  const third=await add("Ще один рівень вкладеності.",second);
  await moderate(third,"approved");
  const rejected=await add("Приклад відхиленого коментаря.",null);
  await moderate(rejected,"rejected");
  const thread=(await send(path)).data.comments;
  assert.equal(thread.length,1);
  assert.equal(thread[0].replies[0].replies[0].id,third);
  const notes=(await send("/notifications",{user:author})).data.filter(n=>n.postId===created);
  assert.equal(notes.length,4);
  await send(path+"/notifications/"+notes[0].notification.id,{method:"PATCH",user:author});
  const read=(await send("/notifications",{user:author})).data.find(n=>n.notification.id===notes[0].notification.id);
  assert.equal(read.notification.read,true);
  say("Moderation, nested replies and notifications",{publishedRoots:thread.length,nestingDepth:3,
    statuses:["pending","approved","rejected"],notifications:notes.length,markedRead:true});
} finally {
  await send(path,{method:"DELETE",user:author,expected:204});
}
await send(path,{expected:404});
console.log("HTTP verification passed");
