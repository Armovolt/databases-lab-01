const ports = [27161,27162,27163];
const members = ports.map((port,i)=>({_id:i,host:"localhost:"+port}));
const first = db.getSiblingDB("admin");
let status;
try {
  status=first.runCommand({replSetGetStatus:1});
} catch (error) {
  if (error.code !== 94) throw error;
  status={codeName:"NotYetInitialized"};
}
if (status.codeName === "NotYetInitialized") {
  const started = first.runCommand({replSetInitiate:{_id:"lab06rs",members}});
  if (!started.ok) throw new Error(JSON.stringify(started));
}
let primary;
const deadline = Date.now()+60000;
while (Date.now()<deadline) {
  status=first.runCommand({replSetGetStatus:1});
  primary=(status.members || []).find(m=>m.stateStr==="PRIMARY");
  if (primary && status.members.filter(m=>m.stateStr==="SECONDARY").length===2) break;
  sleep(500);
}
if (!primary || status.members.filter(m=>m.stateStr==="SECONDARY").length!==2) {
  throw new Error("Expected one primary and two secondaries");
}
printjson(status.members.map(member=>({host:member.name,state:member.stateStr,health:member.health})));
function connect(host, preference) {
  return new Mongo("mongodb://"+host+"/?directConnection=true&readPreference="+preference)
    .getDB("library_replica_demo").checks;
}
const testId = new ObjectId();
const write = connect(primary.name,"primary").insertOne(
  {_id:testId,message:"Перевірка реплікації"},
  {writeConcern:{w:3,wtimeout:15000}}
);
printjson({primary:primary.name,acknowledged:write.acknowledged,writeConcern:3,id:testId});
for(const member of status.members.filter(m=>m.stateStr==="SECONDARY")){
  const second=connect(member.name,"secondary");
  let replicated;
  const readDeadline=Date.now()+10000;
  while(!replicated && Date.now()<readDeadline){
    replicated=second.findOne({_id:testId});
    if(!replicated)sleep(200);
  }
  if(!replicated)throw new Error("Missing replicated document on "+member.name);
  printjson({secondary:member.name,replicated});
}
