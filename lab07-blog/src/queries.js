export const listFields = {
  _id:1,title:1,excerpt:1,authorName:1,categoryId:1,tags:1,views:1,place:1,createdAt:1,
  commentCount:{$size:{$filter:{input:"$comments",as:"comment",cond:{$eq:["$$comment.status","approved"]}}}},
  score:{$sum:"$votes.value"}
};

export function listPipeline({query,tags,category,sort,page,size}) {
  const match = {};
  if(query) match.$text = {$search:query};
  if(tags.length) match.tags = {$all:tags};
  if(category) match.categoryId = category;
  return [
    {$match:match},
    {$sort:sort==="popular"?{views:-1,createdAt:-1,_id:1}:{createdAt:-1,_id:1}},
    {$facet:{
      items:[{$skip:(page-1)*size},{$limit:size},{$project:listFields}],
      total:[{$count:"value"}]
    }}
  ];
}

export const statisticsPipeline = [{$facet:{
  authors:[
    {$group:{_id:"$authorId",name:{$first:"$authorName"},posts:{$sum:1}}},
    {$sort:{posts:-1,_id:1}},{$limit:10}
  ],
  categories:[
    {$group:{_id:"$categoryId",posts:{$sum:1}}},
    {$lookup:{from:"categories",localField:"_id",foreignField:"_id",as:"category"}},
    {$project:{posts:1,name:{$first:"$category.name"}}},{$sort:{posts:-1,_id:1}}
  ],
  totals:[
    {$group:{_id:null,posts:{$sum:1},views:{$sum:"$views"},comments:{$sum:{$size:"$comments"}},
      averageComments:{$avg:{$size:"$comments"}}}},{$project:{_id:0}}
  ]
}}];

export function visibleComments(comments) {
  const byParent = new Map();
  for(const comment of comments) {
    if(comment.status!=="approved") continue;
    const siblings=byParent.get(comment.parentId) || [];
    siblings.push(comment);
    byParent.set(comment.parentId,siblings);
  }
  function children(parent) {
    return (byParent.get(parent) || []).map(comment=>({...comment,replies:children(comment.id)}));
  }
  return children(null);
}
