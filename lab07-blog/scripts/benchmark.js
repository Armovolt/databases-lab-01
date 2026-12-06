import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {performance} from "node:perf_hooks";
import pg from "pg";
import {connectMongo,seedFixture} from "../src/database.js";
import {makeFixture} from "../src/fixtures.js";

const count=5000;
const fixture=makeFixture(count);
const mongo=await connectMongo();
const db=mongo.db("blog_lab07_benchmark");
const sql=new pg.Client({
  connectionString:process.env.PGURL || "postgresql://lab07:lab07-local-demo@127.0.0.1:5435/blog_benchmark",
  connectionTimeoutMillis:5000
});

async function loadPostgres() {
  await sql.query(await readFile(new URL("benchmark-schema.sql",import.meta.url),"utf8"));
  const load=(statement,rows)=>sql.query(statement,[JSON.stringify(rows)]);
  await load(`INSERT INTO users SELECT * FROM jsonb_to_recordset($1::jsonb)
    AS r(id text,name text,role text)`,fixture.users.map(({_id:id,...user})=>({id,...user})));
  await load(`INSERT INTO categories SELECT * FROM jsonb_to_recordset($1::jsonb)
    AS r(id text,name text,description text)`,fixture.categories.map(c=>({id:c._id,name:c.name,description:c.description})));
  await load(`INSERT INTO posts SELECT * FROM jsonb_to_recordset($1::jsonb)
    AS r(id text,author_id text,category_id text,title text,excerpt text,content text,created_at timestamptz,views integer)`,
    fixture.posts.map(p=>({id:p._id,author_id:p.authorId,category_id:p.categoryId,title:p.title,excerpt:p.excerpt,
      content:p.content,created_at:p.createdAt,views:p.views})));
  await load(`INSERT INTO comments SELECT * FROM jsonb_to_recordset($1::jsonb)
    AS r(id text,post_id text,author_id text,parent_id text,body text,status text,created_at timestamptz)`,
    fixture.posts.flatMap(p=>p.comments.map(c=>({id:c.id,post_id:p._id,author_id:c.authorId,
      parent_id:c.parentId,body:c.text,status:c.status,created_at:c.createdAt}))));
  await load(`INSERT INTO post_tags SELECT * FROM jsonb_to_recordset($1::jsonb)
    AS r(post_id text,tag text)`,fixture.posts.flatMap(p=>p.tags.map(tag=>({post_id:p._id,tag}))));
  await load(`INSERT INTO votes SELECT * FROM jsonb_to_recordset($1::jsonb)
    AS r(post_id text,user_id text,value smallint)`,fixture.posts.flatMap(p=>p.votes.map(v=>({post_id:p._id,user_id:v.userId,value:v.value}))));
  for(const table of ["users","categories","posts","comments","post_tags","votes"]) await sql.query("ANALYZE "+table);
}

const samples=30;
const posts=db.collection("posts");
const pgRows=async(statement,values)=>(await sql.query(statement,values)).rows;
const latest=(category)=>posts.find({categoryId:category},{projection:{title:1}}).sort({createdAt:-1,_id:1}).limit(12);
const categorySql="SELECT id,title FROM posts WHERE category_id=$1 ORDER BY created_at DESC,id LIMIT 12";
const detailSql=`SELECT p.id,p.title,u.name AS author,p.content,
    jsonb_agg(jsonb_build_object('id',c.id,'parent',c.parent_id,'text',c.body,'status',c.status)
      ORDER BY c.created_at,c.id) AS comments
  FROM posts p JOIN users u ON u.id=p.author_id JOIN comments c ON c.post_id=p.id
  WHERE p.id=$1 GROUP BY p.id,u.name`;
const aggregateSql="SELECT category_id AS id, count(*)::int AS posts FROM posts GROUP BY category_id ORDER BY category_id";
const id="post-03283";
const operations=[
  ["12 latest posts in MongoDB category",
    async()=>(await latest("mongodb").toArray()).map(row=>({id:row._id,title:row.title})),
    ()=>pgRows(categorySql,["mongodb"])],
  ["Post details with author and four comments",
    async()=>{
      const p=await posts.findOne({_id:id},{projection:{title:1,authorName:1,content:1,comments:1}});
      return [{id:p._id,title:p.title,author:p.authorName,content:p.content,comments:p.comments.map(c=>({
        id:c.id,parent:c.parentId,text:c.text,status:c.status
      }))}];
    },
    ()=>pgRows(detailSql,[id])],
  ["Count posts in all categories",
    ()=>posts.aggregate([{$group:{_id:"$categoryId",posts:{$sum:1}}},{$sort:{_id:1}},
      {$project:{_id:0,id:"$_id",posts:1}}]).toArray(),
    ()=>pgRows(aggregateSql,[])]
];
function quantile(values,p) {
  const sorted=values.slice().sort((a,b)=>a-b);
  return Number(sorted[Math.ceil(sorted.length*p)-1].toFixed(3));
}

try {
  await sql.connect();
  await seedFixture(db,fixture);
  await loadPostgres();
  const mongoCount=await posts.countDocuments();
  const [{posts:pgCount,comments:pgComments}]=await pgRows(`SELECT
    (SELECT count(*)::int FROM posts) AS posts,(SELECT count(*)::int FROM comments) AS comments`,[]);
  const [{comments:mongoComments}]=await posts.aggregate([
    {$group:{_id:null,comments:{$sum:{$size:"$comments"}}}}
  ]).toArray();
  assert.equal(mongoCount,count);
  assert.equal(pgCount,mongoCount);
  assert.equal(mongoComments,pgComments);
  const result={
    posts:count,comments:pgComments,users:fixture.users.length,categories:fixture.categories.length,
    versions:{mongo:(await db.command({buildInfo:1})).version,postgres:(await sql.query("SHOW server_version")).rows[0].server_version},
    iterations:samples,measurements:[]
  };
  for(const [name,queryMongo,queryPg] of operations) {
    const a=await queryMongo(),b=await queryPg();
    assert.deepEqual(a,b,name+" has different results");
    for(let i=0;i<5;i++){await queryMongo();await queryPg();}
    const times=[[],[]], callbacks=[queryMongo,queryPg];
    for(let i=0;i<samples;i++){
      for(const engine of i%2?[1,0]:[0,1]){
        const start=performance.now();
        await callbacks[engine]();
        times[engine].push(performance.now()-start);
      }
    }
    result.measurements.push({name,matchingResults:true,rows:a.length,
      mongoMedianMs:quantile(times[0],.5), pgMedianMs:quantile(times[1],.5),
      mongoP95Ms:quantile(times[0],.95),pgP95Ms:quantile(times[1],.95)});
  }
  const plan=await latest("mongodb").explain("executionStats");
  result.mongoCategoryPlan={winningPlan:plan.queryPlanner.winningPlan,documentsExamined:plan.executionStats.totalDocsExamined};
  const explain=await pgRows("EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON) "+categorySql,["mongodb"]);
  result.pgCategoryPlan=explain[0]["QUERY PLAN"][0];
  console.log(JSON.stringify(result,null,2));
} finally {
  await Promise.all([sql.end(),mongo.close()]);
}
