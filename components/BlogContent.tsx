import Link from "next/link";
import type {ReactNode} from "react";
import {articlePath,blogArticles,blogAuthor,blogLinks,formatBlogDate,type BlogArticle} from "@/lib/educationalBlog";

export function BlogBreadcrumb({article}:{article?:BlogArticle}){
 return <nav className="blog-crumb" aria-label="Breadcrumb"><Link href="/">Home</Link><span aria-hidden="true">/</span>{article?<><Link href="/blog">Blog</Link><span aria-hidden="true">/</span><span aria-current="page">Article</span></>:<span aria-current="page">Blog</span>}</nav>;
}
export function BlogCards({articles,related=false}:{articles:BlogArticle[];related?:boolean}){
 return <div className="blog-cards">{articles.map(article=><article className="blog-card" key={article.slug}>
  <p className="blog-meta"><time dateTime={article.published}>{formatBlogDate(article.published)}</time> · {blogAuthor.name}</p>
  <h3><Link href={articlePath(article)} data-marketing-label={related?"blog_related_article_click":undefined}>{article.title}</Link></h3>
  <p>{article.description}</p>
 </article>)}</div>;
}
export function BlogAuthor(){
 return <aside className="blog-author" aria-label="About the author"><span className="sv-kicker">About the author</span><h2>{blogAuthor.name}</h2><p>{blogAuthor.bio}</p><a href={blogAuthor.businessUrl}>Visit Copper State Bounce</a></aside>;
}
export function BlogParagraph({value,article}:{value:string;article:BlogArticle}){
 const parts=value.split(/(\[(?:calculator|party|bounce|inflatable|signup|related)\])/g);
 return <p>{parts.map((part,index):ReactNode=>{
  if(part==="[related]"){
   const other=blogArticles.find(entry=>entry.slug!==article.slug);
   return other?<Link key={index} href={articlePath(other)} data-marketing-label="blog_related_article_click">{other.title}</Link>:null;
  }
  const key=part.slice(1,-1) as keyof typeof blogLinks;
  if(part.startsWith("[")&&part.endsWith("]")&&key in blogLinks){
   const link=blogLinks[key];
   return <Link key={index} href={link.href} data-marketing-label={key==="calculator"?"blog_profit_calculator_click":key==="signup"?"blog_registration_click":undefined}>{link.label}</Link>;
  }
  return part;
 })}</p>;
}
