const app=document.querySelector("#app");
const profile=document.querySelector("#profile");
const model={users:[],categories:[], filters:{q:"",category:"",tags:"",sort:"latest",page:1}};
const roles={author:"автор",reader:"читач",admin:"адміністратор"};
const date=new Intl.DateTimeFormat("uk-UA",{dateStyle:"medium"});
const number=new Intl.NumberFormat("uk-UA",{maximumFractionDigits:2});
let routeToken=0;

function el(tag,attrs={},...children) {
  const node=document.createElement(tag);
  for(const [key,value] of Object.entries(attrs)) {
    if(value===null || value===undefined || value===false)continue;
    if(key.startsWith("on"))node.addEventListener(key.slice(2),value);
    else if(key==="class")node.className=value;
    else node.setAttribute(key,value===true?"":String(value));
  }
  for(const child of children.flat()) if(child!==null&&child!==undefined) node.append(child);
  return node;
}
const text=(tag,value,cls)=>el(tag,{class:cls},String(value));
const link=(label,href,cls)=>el("a",{href,class:cls},label);
const button=(label,onclick,cls="secondary")=>el("button",{type:"button",class:cls,onclick},label);
const label=(title,input)=>el("label",{},title,input);
const info=()=>el("p",{class:"status",role:"status","aria-live":"polite"});
const account=()=>model.users.find(user=>user._id===profile.value);
const canWrite=()=>account()?.role!=="reader";
const canEdit=post=>account()?.role==="admin" || account()?._id===post.authorId;
const categoryName=id=>model.categories.find(c=>c._id===id)?.name || id;
function show(status,message,error=false) {
  status.classList.toggle("error",error);
  status.textContent=message;
}
async function request(path,method="GET",body) {
  const headers={"X-Demo-User":profile.value};
  if(body!==undefined)headers["Content-Type"]="application/json";
  const res=await fetch("/api"+path,{
    method,headers,body:body===undefined?undefined:JSON.stringify(body)
  });
  if(res.status===204)return null;
  const data=await res.json();
  if(!res.ok)throw new Error(data.error || "Запит не виконано.");
  return data;
}
function options(select,values,current) {
  for(const [value,name] of values)select.append(el("option",{value},name));
  select.value=current;
  return select;
}
function categorySelect(current,all=false) {
  return options(el("select",{name:"category",required:!all}),
    [...(all?[["","Усі категорії"]]:[["","Вибери категорію"]]),...model.categories.map(c=>[c._id,c.name])],current);
}
function card(post) {
  return el("article",{class:"card"},
    text("div",categoryName(post.categoryId),"eyebrow"),
    el("h3",{},link(post.title,"#post/"+post._id)),
    text("p",post.excerpt),
    el("div",{class:"tags"},post.tags.map(t=>text("span",t,"tag"))),
    el("div",{class:"meta card-footer"},[
      post.authorName,date.format(new Date(post.createdAt)),
      "Перегляди "+post.views,"Рейтинг "+post.score,
      post.distanceKm===undefined?null:number.format(post.distanceKm)+" км"
    ].filter(Boolean).map(x=>text("span",x)))
  );
}

async function home(token) {
  const f=model.filters;
  const filter=el("form",{class:"form filters"},
    label("Пошук",el("input",{name:"q",type:"search",placeholder:"Назва або текст допису",value:f.q,maxlength:120})),
    label("Теги через кому",el("input",{name:"tags",placeholder:"дані, практика",value:f.tags,maxlength:330})),
    label("Категорія",categorySelect(f.category,true)),
    label("Сортування",options(el("select",{name:"sort"}),[["latest","Спочатку нові"],["popular","За переглядами"]],f.sort)),
    el("button",{type:"submit"},"Знайти")
  );
  filter.addEventListener("submit",event=>{
    event.preventDefault();
    const values=Object.fromEntries(new FormData(filter));
    model.filters={...values,q:values.q.trim(),tags:values.tags.split(",").map(s=>s.trim()).filter(Boolean).join(","),page:1};
    render();
  });
  const result=el("section",{"aria-label":"Результати пошуку"},text("p","Завантаження дописів…","muted"));
  app.replaceChildren(
    el("section",{class:"hero"},el("div",{},text("h1","Блог про дані"),
      text("p","Практичні дописи про бази даних, веброзробку й вимірювання.")),
      canWrite()?link("Створити допис","#new","button"):null),
    filter,result
  );
  const data=await request("/posts?"+new URLSearchParams(f));
  if(token!==routeToken)return;
  function go(page){model.filters.page=page;render();}
  result.replaceChildren(
    el("div",{class:"list-heading"},text("h2","Дописи"),text("span","Знайдено: "+data.total,"result")),
    data.items.length?el("div",{class:"grid"},data.items.map(card)):text("p","За цими умовами дописів немає.","muted"),
    el("div",{class:"pager"},el("button",{type:"button",class:"secondary",disabled:data.page<=1,onclick:()=>go(data.page-1)},"Попередня"),
      text("span","Сторінка "+data.page+" з "+data.pages),
      el("button",{type:"button",class:"secondary",disabled:data.page>=data.pages,onclick:()=>go(data.page+1)},"Наступна"))
  );
}

function postForm(post=null) {
  const location=post?.location?.coordinates || [];
  const input=(name,value,extra={})=>el("input",{name,value,...extra});
  const form=el("form",{class:"form editor"},
    el("label",{class:"wide"},"Назва",input("title",post?.title,{required:true,maxlength:160})),
    label("Категорія",categorySelect(post?.categoryId || "")),
    label("Теги через кому",input("tags",post?.tags.join(", "),{required:true,maxlength:330})),
    el("label",{class:"wide"},"Короткий опис",input("excerpt",post?.excerpt,{maxlength:300})),
    el("label",{class:"wide"},"Текст",el("textarea",{name:"content",required:true,rows:8,maxlength:6000},post?.content || "")),
    label("Місце",input("place",post?.place,{maxlength:80})),
    el("div",{}),
    label("Широта",input("latitude",location[1],{type:"number",min:-90,max:90,step:"any"})),
    label("Довгота",input("longitude",location[0],{type:"number",min:-180,max:180,step:"any"}))
  );
  const status=info();
  const submit=el("button",{type:"submit"},post?"Зберегти зміни":"Опублікувати");
  form.append(el("div",{class:"wide actions"},submit,link("Скасувати",post?"#post/"+post._id:"#home")),status);
  form.onsubmit=async event=>{
    event.preventDefault();
    const {title,excerpt,content,category,tags,latitude,longitude,place}=Object.fromEntries(new FormData(form));
    submit.disabled=true;
    try {
      const body={title,excerpt,content,categoryId:category,tags:tags.split(",").map(t=>t.trim()).filter(Boolean),
        location:latitude||longitude?{latitude,longitude}:null,place,version:post?.version};
      const saved=await request(post?"/posts/"+post._id:"/posts",post?"PATCH":"POST",body);
      window.location.hash="#post/"+(post?post._id:saved._id);
    } catch(error){show(status,error.message,true);}
    finally {submit.disabled=false;}
  };
  return form;
}
function commentForm(post, parentId=null) {
  const status=info();
  const area=el("textarea",{required:true,maxlength:1000,rows:2,name:"text"});
  const submit=el("button",{type:"submit"},"Надіслати на модерацію");
  const form=el("form",{class:"form"},label(parentId?"Відповідь":"Коментар",area),submit,status);
  form.onsubmit=async event=>{
    event.preventDefault();
    submit.disabled=true;
    try {
      await request("/posts/"+post._id+"/comments","POST",{text:area.value,parentId});
      area.value="";
      show(status,"Коментар очікує модерації.");
    } catch(error){show(status,error.message,true);}
    finally {submit.disabled=false;}
  };
  return form;
}
function commentTree(post,comments) {
  return el("ul",{class:"thread"},comments.map(c=>{
    const box=el("li",{class:"comment"},text("strong",c.authorName),
      text("span"," · "+date.format(new Date(c.createdAt)),"meta"),text("p",c.text));
    box.append(button("Відповісти",()=>{
      const old=box.querySelector(":scope > form");
      if(old){old.remove();return;}
      box.append(commentForm(post,c.id));
      box.querySelector(":scope > form textarea").focus();
    }));
    if(c.replies.length)box.append(commentTree(post,c.replies));
    return box;
  }));
}
async function detail(id,token,countView=true) {
  if(countView)await request("/posts/"+id+"/views","POST");
  const post=await request("/posts/"+id);
  if(token!==routeToken)return;
  const status=info();
  const votes=value=>post.votes.filter(v=>v.value===value).length;
  const myVote=post.votes.find(v=>v.userId===profile.value)?.value;
  async function vote(value) {
    try {
      await request("/posts/"+id+"/vote","PUT",{value:myVote===value?0:value});
      await detail(id,token,false);
    } catch(error){show(status,error.message,true);}
  }
  app.replaceChildren(link("Усі дописи","#home"),
    el("article",{class:"panel article"},
      text("div",categoryName(post.categoryId),"eyebrow"),text("h1",post.title),
      text("p",post.authorName+" · "+date.format(new Date(post.createdAt))+" · "+post.views+" переглядів","meta"),
      el("div",{class:"tags"},post.tags.map(t=>text("span",t,"tag"))),
      text("p",post.content,"article-body"),
      post.place?text("p","Місце: "+post.place,"meta"):null,
      el("div",{class:"actions"},
        el("button",{type:"button",class:myVote===1?"":"secondary","aria-pressed":String(myVote===1),onclick:()=>vote(1)},"Подобається "+votes(1)),
        el("button",{type:"button",class:myVote===-1?"":"secondary","aria-pressed":String(myVote===-1),onclick:()=>vote(-1)},"Не подобається "+votes(-1)),
        canEdit(post)?link("Редагувати","#edit/"+id):null,
        canEdit(post)?link("Історія версій","#history/"+id):null
      ),status
    ),el("section",{class:"panel article"},text("h2","Коментарі"),commentForm(post),
      post.comments.length?commentTree(post,post.comments):text("p","Схвалених коментарів ще немає.","muted"))
  );
}
async function analytics(token) {
  app.replaceChildren(text("h1","Аналітика"),text("p","Завантаження…","muted"));
  const data=await request("/statistics");
  if(token!==routeToken)return;
  const totals=data.totals;
  function chart(caption,rows) {
    const max=Math.max(1,...rows.map(r=>r.posts));
    return el("section",{class:"panel"},text("h2",caption),
      rows.map(row=>el("div",{class:"chart-row"},text("span",row.name),
        el("progress",{value:row.posts,max,"aria-label":row.name+": "+row.posts}),
        text("strong",row.posts))));
  }
  app.replaceChildren(text("h1","Аналітика блогу"),
    el("section",{class:"metrics","aria-label":"Підсумки"},[
      ["Дописи",totals.posts],["Перегляди",totals.views],["Коментарі",totals.comments],["Коментарів на допис",totals.averageComments]
    ].map(([key,value])=>el("div",{class:"metric"},text("strong",number.format(value)),text("span",key)))),
    el("div",{class:"charts"},chart("Дописи за категоріями",data.categories),chart("Топ 10 авторів",data.authors)));
}
function nearby() {
  const token=routeToken;
  const results=el("section",{});
  const status=info();
  const form=el("form",{class:"form geo"},
    ...[["latitude","Широта",50.7472,-90,90],["longitude","Довгота",25.3254,-180,180],["radius","Радіус, км",50,1,500]]
      .map(([name,title,value,min,max])=>label(title,el("input",{type:"number",step:"any",name,value,min,max,required:true}))),
    el("button",{type:"submit"},"Знайти поруч"));
  form.onsubmit=async e=>{
    e.preventDefault();
    try {
      const {items}=await request("/posts/nearby?"+new URLSearchParams(new FormData(form)));
      if(token!==routeToken)return;
      show(status,"Знайдено: "+items.length);
      results.replaceChildren(el("div",{class:"grid"},items.map(card)));
    }catch(error){show(status,error.message,true);}
  };
  app.replaceChildren(text("h1","Пошук за координатами"),form,status,results);
}
async function moderation(token) {
  const rows=await request("/moderation");
  if(token!==routeToken)return;
  const status=info();
  app.replaceChildren(text("h1","Модерація коментарів"),status,
    rows.length?el("ul",{class:"rows panel"},rows.map(({title,postId,comment})=>{
      const row=el("li",{},text("strong",comment.authorName+" · "),link(title,"#post/"+postId),text("p",comment.text));
      async function resolve(value){
        try {
          await request("/posts/"+postId+"/comments/"+comment.id,"PATCH",{status:value});
          row.remove();
          show(status,value==="approved"?"Коментар схвалено.":"Коментар відхилено.");
        }catch(error){show(status,error.message,true);}
      }
      row.append(el("div",{class:"actions"},button("Схвалити",()=>resolve("approved"),""),button("Відхилити",()=>resolve("rejected"))));
      return row;
    })):text("p","Коментарів на модерації немає.","muted")
  );
}
async function notifications(token) {
  const rows=await request("/notifications");
  if(token!==routeToken)return;
  const status=info();
  app.replaceChildren(text("h1","Сповіщення"),status,
    rows.length?el("ul",{class:"rows panel"},rows.map(({postId,title,notification:n})=>{
      const row=el("li",{},text("strong",n.actorName+" · "),link(title,"#post/"+postId),
        text("p",date.format(new Date(n.createdAt))+(n.read?" · Прочитано":" · Новий коментар"),"meta"));
      if(!n.read)row.append(button("Позначити прочитаним",async ()=>{
        try {await request("/posts/"+postId+"/notifications/"+n.id,"PATCH");await notifications(token);}
        catch(error){show(status,error.message,true);}
      }));
      return row;
    })):text("p","Сповіщень ще немає.","muted")
  );
}
async function history(id,token) {
  const item=await request("/posts/"+id+"/history");
  if(token!==routeToken)return;
  app.replaceChildren(link("До допису","#post/"+id),text("h1","Історія версій"),
    text("p","Поточна версія: "+item.version),
    ...item.history.slice().reverse().map(v=>el("article",{class:"panel article"},
      text("h2","Версія "+v.version+" · "+v.title),text("p",date.format(new Date(v.updatedAt)),"meta"),
      text("p",v.content,"article-body")))
  );
}
async function render(countView=true) {
  const token=++routeToken;
  const [page,id]=(window.location.hash.slice(1)||"home").split("/");
  for(const item of document.querySelectorAll("nav a")) {
    if(item.hash==="#"+page)item.setAttribute("aria-current","page");
    else item.removeAttribute("aria-current");
  }
  try {
    if(page==="home")await home(token);
    else if(page==="post"&&id)await detail(id,token,countView);
    else if(page==="analytics")await analytics(token);
    else if(page==="nearby")nearby();
    else if(page==="moderation")await moderation(token);
    else if(page==="notifications")await notifications(token);
    else if(page==="history"&&id)await history(id,token);
    else if(page==="new"&&canWrite())app.replaceChildren(link("Усі дописи","#home"),text("h1","Новий допис"),postForm());
    else if(page==="edit"&&id) {
      const post=await request("/posts/"+id);
      if(token!==routeToken)return;
      if(!canEdit(post))throw new Error("Ця роль не може редагувати допис.");
      app.replaceChildren(link("До допису","#post/"+id),text("h1","Редагувати допис"),postForm(post));
    } else throw new Error("Сторінка недоступна.");
  } catch(error) {
    if(token===routeToken)app.replaceChildren(link("Усі дописи","#home"),text("p",error.message,"status error"));
  }
}
function switchProfile() {
  const current=account();
  localStorage.setItem("lab07-profile",profile.value);
  document.querySelector("[data-admin]").hidden=current.role!=="admin";
  document.querySelector("[data-author]").hidden=current.role==="reader";
}
try {
  [model.users,model.categories]=await Promise.all([request("/users"),request("/categories")]);
  const saved=localStorage.getItem("lab07-profile");
  options(profile,model.users.map(user=>[user._id,user.name+" — "+roles[user.role]]),
    model.users.some(user=>user._id===saved)?saved:model.users[0]._id);
  switchProfile();
  profile.onchange=()=>{switchProfile();render(false);};
  window.addEventListener("hashchange",()=>render());
  await render();
} catch(error){app.replaceChildren(text("p",error.message,"status error"));}
