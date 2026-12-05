const check = {eq(a,b){if(a!==b)throw new Error("Expected "+b+", got "+a);},gt(a,b){if(!(a>b))throw new Error("Expected "+a+" > "+b);},commandWorked(result){if(!result.ok)throw new Error(JSON.stringify(result));},throws(run){try{run();}catch(e){return e;}throw new Error("Expected an error");}};
const library = db.getSiblingDB("library");
const books = library.books;
print("Валідація JSON Schema");
const schema = {
  bsonType:"object",
  required:["title","author_id","publication_year","pages","genres","available","catalog_code","version"],
  properties:{
    title:{bsonType:"string",minLength:1},
    author_id:{bsonType:"int",minimum:1},
    publication_year:{bsonType:"int",minimum:1450,maximum:2100},
    pages:{bsonType:"int",minimum:1},
    genres:{bsonType:"array",minItems:1,items:{bsonType:"string"}},
    available:{bsonType:"bool"},
    catalog_code:{bsonType:"string",minLength:1},
    version:{bsonType:"int",minimum:1},
    history:{bsonType:"array",items:{bsonType:"object",required:["version","changedAt","snapshot"]}}
  }
};
check.commandWorked(library.runCommand({collMod:"books",validator:{$jsonSchema:schema},validationLevel:"strict",validationAction:"error"}));
check.eq(books.countDocuments({$jsonSchema:schema}),10);
const sample=books.findOne({_id:1},{_id:0});
printjson(books.insertOne({...sample,_id:102,catalog_code:"DEMO-102"}));
printjson(books.deleteOne({_id:102}));
const rejected = check.throws(()=>books.insertOne({...sample,_id:103,catalog_code:"DEMO-103",pages:NumberInt(-7)}));
check.eq(rejected.code,121);
printjson({rejected:rejected.code,wrongField:"pages",inserted:books.countDocuments({_id:103})});

print("Геопошук у радіусі 20 км");
printjson(library.users.createIndex({location:"2dsphere"},{name:"user_location_2dsphere"}));
const nearby=library.users.aggregate([
  {$geoNear:{near:{type:"Point",coordinates:[24.71,50.74]},distanceField:"distance_m",maxDistance:20000,spherical:true,key:"location"}},
  {$project:{_id:0,name:1,distance_m:{$round:["$distance_m",0]}}},{$limit:5}
]).toArray();
check.gt(nearby.length,0);
printjson(nearby);

print("Версіонування книги з атомарним збереженням попереднього стану");
function reviseBook(id, expectedVersion, pages) {
  return books.updateOne({_id:id,version:expectedVersion},[{$set:{
    history:{$concatArrays:[{$ifNull:["$history",[]]},[{
      version:"$version",changedAt:"$$NOW",snapshot:{title:"$title",pages:"$pages",available:"$available"}
    }]]},
    pages, version:{$add:["$version",NumberInt(1)]}
  }}]);
}
check.eq(reviseBook(3,1,196).modifiedCount,1);
check.eq(reviseBook(3,2,200).modifiedCount,1);
check.eq(reviseBook(3,1,205).matchedCount,0);
printjson(books.findOne({_id:3},{_id:0,title:1,pages:1,version:1,history:1}));

print("Пошук українських словоформ через словник нормалізації");
const lemmas = new Map([
  ["карпати",["карпати","карпатах","карпат","карпатами"]],
  ["свобода",["свобода","свободу","свободи","свободою"]],
  ["ліс",["ліс","лісу","лісі","лісом"]],
  ["книга",["книга","книгу","книги","книгою","книгах"]],
  ["україна",["україна","україну","україни","україні"]]
]);
const wordToLemma = new Map([...lemmas].flatMap(([root,forms])=>forms.map(form=>[form,root])));
function words(text) {
  return text.normalize("NFC").toLocaleLowerCase("uk-UA").match(/\p{L}+(?:[’']\p{L}+)*/gu) || [];
}
function normalize(text) {
  return [...new Set(words(text).map(word=>wordToLemma.get(word)||word))];
}
for (const book of books.find({}, {title:1,description:1}).toArray()) {
  const terms=normalize(book.title+" "+book.description);
  books.updateOne({_id:book._id},{$set:{search_terms:terms}});
}
function search(query, normalizeQuery) {
  const term=normalizeQuery?normalize(query).join(" "):query;
  return books.find({$text:{$search:term}},{_id:0,title:1}).sort({title:1}).toArray().map(book=>book.title);
}
const literal=search("Карпатами",false);
check.eq(literal.length,0);
printjson({query:"Карпатами",literal});
for(const query of ["Карпати","Карпатах","Карпатами","свободою"]){
  const results=search(query,true);
  check.eq(results.length,2);
  printjson({query,normalized:normalize(query),results});
}
