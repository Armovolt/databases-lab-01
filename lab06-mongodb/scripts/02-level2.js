const check = {eq(a,b){if(a!==b)throw new Error("Expected "+b+", got "+a);},gt(a,b){if(!(a>b))throw new Error("Expected "+a+" > "+b);},commandWorked(result){if(!result.ok)throw new Error(JSON.stringify(result));},throws(run){try{run();}catch(e){return e;}throw new Error("Expected an error");}};
const library = db.getSiblingDB("library");
const display = {_id:0,title:1,publication_year:1};
print("Складний фільтр");
printjson(library.books.find({$and:[
  {genres:{$in:["повість","роман"]}},
  {$or:[{title:{$regex:"^Т", $options:"i"}},{publication_year:{$gte:1920}}]}
]},display).sort({title:1}).toArray());

print("Кількість книг і середня кількість сторінок за жанром");
printjson(library.books.aggregate([
  {$unwind:"$genres"},
  {$group:{_id:"$genres",book_count:{$sum:1},avg_pages:{$avg:"$pages"}}},
  {$sort:{book_count:-1,_id:1}}
]).toArray());

print("Складені індекси");
printjson(library.books.createIndex({available:1,publication_year:-1},{name:"available_year"}));
printjson(library.books.createIndex({author_id:1,publication_year:-1},{name:"author_year"}));
const stats = library.books.find({available:true,publication_year:{$gte:1900}}).sort({publication_year:-1})
  .hint("available_year").explain("executionStats");
printjson({plan:stats.queryPlanner.winningPlan,docsExamined:stats.executionStats.totalDocsExamined});

print("Об'єднання books та authors");
const authorLookup = {$lookup:{from:"authors",localField:"author_id",foreignField:"_id",as:"author_record"}};
printjson(library.books.aggregate([
  {$match:{_id:3}},authorLookup,{$unwind:"$author_record"},
  {$project:{_id:0,title:1,author_name:"$author_record.name",language:"$author_record.profile.language"}}
]).toArray());

print("Представлення доступних книг");
check.commandWorked(library.createView("available_books","books",[
  {$match:{available:true}},{$project:{_id:0,title:1,author_name:"$author.name",publication_year:1}}
]));
printjson(library.available_books.find().sort({publication_year:-1,title:1}).toArray());

print("Вбудований текстовий пошук");
printjson(library.books.createIndex({title:"text",description:"text",search_terms:"text"},{
  name:"book_text",default_language:"none",weights:{title:5,description:2,search_terms:1}
}));
const hits = library.books.find({$text:{$search:"свободу"}},{_id:0,title:1,score:{$meta:"textScore"}})
  .sort({score:{$meta:"textScore"},title:1}).toArray();
check.eq(hits.length,2);
printjson(hits);
