import { MongoClient } from "mongodb";

export const uri = process.env.MONGO_URI || "mongodb://127.0.0.1:27017";
export const databaseName = process.env.MONGO_DB || "blog_system";
const str = (maxLength) => ({bsonType:"string", minLength:1, maxLength});
const tags = {bsonType:"array",minItems:1,maxItems:8,items:str(40)};
const nonnegative = {bsonType:["int","long"],minimum:0};
const date = {bsonType:"date"};
const point = {
  bsonType:["object","null"],
  required:["type","coordinates"],
  properties:{type:{enum:["Point"]},coordinates:{bsonType:"array",minItems:2,maxItems:2,items:{bsonType:["double","int","long"]}}}
};
export const schemas = {
  users: {bsonType:"object",required:["_id","name","role"],properties:{
    _id:str(96),name:str(100),role:{enum:["author","reader","admin"]}
  }},
  categories: {bsonType:"object",required:["_id","name","description","tags"],properties:{
    _id:str(96),name:str(80),description:str(300),tags
  }},
  posts: {bsonType:"object", required:[
    "_id","title","excerpt","content","authorId","authorName","categoryId","tags","createdAt",
    "updatedAt","views","comments","votes","version","history","notifications"
  ],properties:{
    _id:str(96),title:str(160),excerpt:str(300),content:str(6000),authorId:str(96),
    authorName:str(100),categoryId:str(96),tags,createdAt:date,updatedAt:date,views:nonnegative,
    version:{bsonType:"int",minimum:1},location:point,place:{bsonType:["string","null"],maxLength:80},
    comments:{bsonType:"array",maxItems:250,items:{bsonType:"object",
      required:["id","parentId","authorId","authorName","text","status","createdAt"],
      properties:{id:str(96),parentId:{bsonType:["string","null"]},authorId:str(96),
        authorName:str(100),text:str(1000),status:{enum:["pending","approved","rejected"]},createdAt:date}
    }},
    votes:{bsonType:"array",items:{bsonType:"object",required:["userId","value"],
      properties:{userId:str(96),value:{enum:[-1,1]}}}},
    history:{bsonType:"array",maxItems:100,items:{bsonType:"object",
      required:["version","title","content","excerpt","categoryId","tags","updatedAt","editorId"],
      properties:{version:{bsonType:"int",minimum:1},title:str(160),content:str(6000),
        excerpt:str(300),categoryId:str(96),tags,updatedAt:date,editorId:str(96),location:point,place:{bsonType:["string","null"]}}}},
    notifications:{bsonType:"array",maxItems:250,items:{bsonType:"object",
      required:["id","commentId","actorName","createdAt","read"],
      properties:{id:str(96),commentId:str(96),actorName:str(100),createdAt:date,read:{bsonType:"bool"}}}}
  }}
};
export const postIndexes = [
  {key:{authorId:1,createdAt:-1,_id:1},name:"by_author_date"},
  {key:{categoryId:1,createdAt:-1,_id:1},name:"by_category_date"},
  {key:{createdAt:-1,_id:1},name:"by_date"},
  {key:{tags:1},name:"by_tags"},
  {key:{title:"text",content:"text"},name:"post_text",default_language:"none",weights:{title:5}},
  {key:{location:"2dsphere"},name:"post_location"}
];
export async function connectMongo() {
  const client = new MongoClient(uri,{serverSelectionTimeoutMS:5000});
  await client.connect();
  return client;
}
export async function prepareCollections(database) {
  const names = new Set((await database.listCollections({}, {nameOnly:true}).toArray()).map(c=>c.name));
  for (const [name, schema] of Object.entries(schemas)) {
    const validation = {validator:{$jsonSchema:schema},validationLevel:"strict",validationAction:"error"};
    if (names.has(name)) await database.command({collMod:name,...validation});
    else await database.createCollection(name,validation);
  }
  await database.collection("categories").createIndex({name:1},{name:"unique_category_name",unique:true});
  await database.collection("posts").createIndexes(postIndexes);
}
export async function seedFixture(database, fixture) {
  await prepareCollections(database);
  for (const [name, documents] of Object.entries(fixture)) {
    await database.collection(name).bulkWrite(documents.map(({_id,...fields})=>({
      updateOne:{filter:{_id},update:{$setOnInsert:fields},upsert:true}
    })));
  }
}
