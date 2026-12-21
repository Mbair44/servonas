import type {Metadata} from "next";
import {notFound} from "next/navigation";
import Link from "next/link";
import {BlogAuthor,BlogBreadcrumb,BlogCards,BlogParagraph} from "@/components/BlogContent";
import {articlePath,blogArticles,blogAuthor,blogBase,blogLinks,formatBlogDate,launchSales,formatSales} from "@/lib/educationalBlog";

type Props={params:Promise<{slug:string}>};
export const dynamicParams=false;
export function generateStaticParams(){return blogArticles.map(({slug})=>({slug}));}
export async function generateMetadata({params}:Props):Promise<Metadata>{
 const {slug}=await params;
 const entry=blogArticles.find(item=>item.slug===slug);
 if(!entry)return {};
 const url=blogBase+articlePath(entry);
 return {title:{absolute:`${entry.title} | Servonas`},description:entry.description,authors:[{name:blogAuthor.name,url:blogAuthor.businessUrl}],alternates:{canonical:url},
  openGraph:{type:"article",title:entry.title,description:entry.description,url,publishedTime:entry.published,authors:[blogAuthor.businessUrl],siteName:"Servonas"},
  twitter:{card:"summary",title:entry.title,description:entry.description}};
}
export default async function ArticlePage({params}:Props){
 const {slug}=await params;
 const article=blogArticles.find(entry=>entry.slug===slug);
 if(!article)notFound();
 const url=blogBase+articlePath(article);
 const schema={"@context":"https://schema.org","@graph":[
  {"@type":"BlogPosting","@id":url+"#article",headline:article.title,description:article.description,datePublished:article.published,
   mainEntityOfPage:{"@type":"WebPage","@id":url},author:{"@type":"Person",name:blogAuthor.name,url:blogAuthor.businessUrl,
    worksFor:{"@type":"Organization",name:"Copper State Bounce",url:blogAuthor.businessUrl}},
   publisher:{"@type":"Organization",name:"Servonas",url:blogBase}},
  {"@type":"BreadcrumbList",itemListElement:[
   {"@type":"ListItem",position:1,name:"Home",item:blogBase+"/"},
   {"@type":"ListItem",position:2,name:"Blog",item:blogBase+"/blog"},
   {"@type":"ListItem",position:3,name:article.title,item:url}]}
 ]};
 return <main className="blog-page"><div className="sv-container blog-container">
  <script type="application/ld+json" dangerouslySetInnerHTML={{__html:JSON.stringify(schema).replace(/</g,"\\u003c")}}/>
  <BlogBreadcrumb article={article}/>
  <article><header className="blog-heading"><span className="sv-kicker">Rental business guide</span><h1>{article.title}</h1>
   <p className="blog-meta">By {blogAuthor.name} · <time dateTime={article.published}>{formatBlogDate(article.published)}</time></p>
   <p>{article.description}</p>
  </header>
  <div className="blog-reading"><nav className="blog-toc" aria-label="Table of contents"><h2>In this article</h2><ol>{article.sections.map(section=><li key={section.id}><a href={`#${section.id}`}>{section.title}</a></li>)}</ol></nav>
   {article.sections.map(section=><section className="blog-section" id={section.id} key={section.id}><h2>{section.title}</h2>{section.id==="first-three-months"&&<table className="blog-sales">
    <caption>Copper State Bounce sales</caption>
    <thead><tr><th scope="col">Month</th><th scope="col">Sales</th></tr></thead>
    <tbody>{launchSales.map(row=><tr key={row.month}><th scope="row">{row.month}</th><td>{formatSales(row.cents)}</td></tr>)}</tbody>
    <tfoot><tr><th scope="row">Total</th><td>{formatSales(launchSales.reduce((sum,row)=>sum+row.cents,0))}</td></tr></tfoot>
   </table>}{section.paragraphs.map((paragraph,index)=><BlogParagraph key={index} value={paragraph} article={article}/>)}</section>)}
   <BlogAuthor/>
   <section className="blog-cta"><h2>Explore Servonas</h2><p>See how Servonas supports rental bookings, inventory, and delivery planning.</p>
    <Link className="sv-button" href={blogLinks.signup.href} data-acquisition-signup data-marketing-label="blog_registration_click">{blogLinks.signup.label}</Link>
   </section>
  </div></article>
  <section className="blog-related"><h2>Related article</h2><BlogCards articles={blogArticles.filter(entry=>entry.slug!==slug)} related/></section>
 </div></main>;
}
