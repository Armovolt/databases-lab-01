import {connectMongo,databaseName,seedFixture} from "../src/database.js";
import {makeFixture} from "../src/fixtures.js";

const client = await connectMongo();
try {
  const database = client.db(databaseName);
  await seedFixture(database,makeFixture());
  const report = {};
  for (const name of ["users","categories","posts"]) report[name] = await database.collection(name).countDocuments();
  const [{comments}] = await database.collection("posts").aggregate([
    {$group:{_id:null,comments:{$sum:{$size:"$comments"}}}}
  ]).toArray();
  report.comments = comments;
  report.database = database.databaseName;
  console.log(JSON.stringify(report,null,2));
} finally {
  await client.close();
}
