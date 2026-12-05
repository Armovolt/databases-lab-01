const check = {eq(a,b){if(a!==b)throw new Error("Expected "+b+", got "+a);},gt(a,b){if(!(a>b))throw new Error("Expected "+a+" > "+b);},commandWorked(result){if(!result.ok)throw new Error(JSON.stringify(result));},throws(run){try{run();}catch(e){return e;}throw new Error("Expected an error");}};
const library = db.getSiblingDB("library");
if (library.getCollectionNames().some(name=>!["books","authors","users"].includes(name))) throw new Error("Expected a fresh laboratory database");
const titles = [
  ["Кобзар","Тарас Шевченко",1840,240,"поезія","Збірка поезій про Україну."],
  ["Лісова пісня","Леся Українка",1911,128,"драма","Драма-феєрія про ліс і свободу."],
  ["Захар Беркут","Іван Франко",1883,192,"повість","Історія громади в Карпатах."],
  ["Тіні забутих предків","Михайло Коцюбинський",1911,112,"повість","Життя гуцулів серед Карпат."],
  ["Тигролови","Іван Багряний",1944,312,"роман","Пригодницька історія про свободу."],
  ["Енеїда","Іван Котляревський",1798,208,"поезія","Подорож Енея у бурлескній поемі."],
  ["Місто","Валер’ян Підмогильний",1928,288,"роман","Життя студента в Києві."],
  ["Земля","Ольга Кобилянська",1902,256,"повість","Родинна історія на Буковині."],
  ["Камінний хрест","Василь Стефаник",1900,96,"новела","Історія про еміграцію і пам’ять про дім."],
  ["Маруся","Григорій Квітка-Основ’яненко",1834,120,"повість","Історія кохання в українському селі."]
];
const authors = titles.map(([, name], i) => ({
  _id: i + 1, name, profile: { language: "uk", country: "Україна" }, genres: [titles[i][4]]
}));
const books = titles.map(([title, name, year, pages, genre, description], i) => ({
  _id: i + 1, title, author_id: authors[i]._id, author: { name },
  publication_year: year, pages, genres: [genre], description, available: i % 3 !== 0,
  catalog_code: "B-" + String(i + 1).padStart(3, "0"), version: NumberInt(1)
}));
const users = Array.from({length: 10}, (_, i) => ({
  _id: i + 1, name: "Читач " + (i + 1), contact: {email: "reader"+(i + 1)+"@example.test"},
  interests: [titles[i][4]], location: {type:"Point", coordinates:[24.5+i*0.06,50.7+i*0.015]}
}));
for (const [name, documents] of [["books",books],["authors",authors],["users",users]]) {
  if (library.getCollectionNames().includes(name)) {
    check.eq(library[name].countDocuments(),documents.length);
    printjson({collection:name,count:library[name].countDocuments()});
    continue;
  }
  library.createCollection(name);
  printjson({collection:name,count:Object.keys(library[name].insertMany(documents).insertedIds).length});
}
const projection = {_id:0,title:1,publication_year:1};
print("CRUD");
printjson(library.books.insertOne({...books[0], _id:101, catalog_code:"DEMO-101", title:"Тестове видання"}));
printjson(library.books.find({title:"Кобзар"},projection).toArray());
printjson(library.books.find({publication_year:{$gte:1900},available:true},projection).sort({title:1}).toArray());
printjson(library.books.updateOne({_id:101},{$set:{available:true},$addToSet:{genres:"демо"}}));
printjson(library.books.findOne({_id:101},{_id:0,title:1,available:1,genres:1}));
printjson(library.books.deleteOne({_id:101,catalog_code:"DEMO-101"}));
check.eq(library.books.countDocuments({_id:101}),0);
printjson(Object.fromEntries(["books","authors","users"].map(name=>[name,library[name].countDocuments()])));

const benchmark = library.books_benchmark;
for(let start=0;start<100000;start+=5000){
  benchmark.insertMany(Array.from({length:5000},(_,i)=>{
    const n=start+i;
    return {catalog_code:"TEST-"+n,publication_year:1800+n%230,
      genres:[n%1000===0?"рідкісний жанр":"проза","каталог"]};
  }));
}
const queries = [
  {catalog_code:"TEST-99991"},
  {publication_year:2025},
  {genres:"рідкісний жанр"}
];
const indexSpecs = [
  [{catalog_code:1},{name:"catalog_code_unique",unique:true}],
  [{publication_year:1},{name:"publication_year_1"}],
  [{genres:1},{name:"genres_multikey"}]
];
function measure(phase) {
  for(const filter of queries){
    benchmark.find(filter).itcount(); // Прогрів перед замірами.
    const samples = Array.from({length:5},()=>benchmark.find(filter).explain("executionStats"));
    const stats = samples[0].executionStats;
    const plan = samples[0].queryPlanner.winningPlan;
    function stages(node){
      if(!node || typeof node!=="object")return [];
      return [...(node.stage?[node.stage+(node.indexName?" "+node.indexName:"")]:[]),...Object.values(node).flatMap(stages)];
    }
    printjson({phase,filter,stages:[...new Set(stages(plan))],nReturned:stats.nReturned,
      docsExamined:stats.totalDocsExamined,keysExamined:stats.totalKeysExamined,
      timeMs:samples.map(s=>s.executionStats.executionTimeMillis)});
  }
}
measure("before");
for(const [keys,options] of indexSpecs){
  printjson({books:library.books.createIndex(keys,options),benchmark:benchmark.createIndex(keys,options)});
}
measure("after");
