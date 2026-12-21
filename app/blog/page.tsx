import type {Metadata} from "next";
import {BlogBreadcrumb,BlogCards} from "@/components/BlogContent";
import {blogArticles} from "@/lib/educationalBlog";

const title="Bounce House Business Guides | Servonas Blog";
const description="Practical rental business lessons from Matthew Bair, owner of Copper State Bounce and founder of Servonas.";
const url="https://servonas.com/blog";
export const metadata:Metadata={title:{absolute:title},description,alternates:{canonical:url},openGraph:{type:"website",title,description,url},twitter:{card:"summary",title,description}};
export default function BlogIndex(){
 const breadcrumb={"@context":"https://schema.org","@type":"BreadcrumbList",itemListElement:[
  {"@type":"ListItem",position:1,name:"Home",item:"https://servonas.com/"},
  {"@type":"ListItem",position:2,name:"Blog",item:url}
 ]};
 return <main className="blog-page"><div className="sv-container blog-container">
  <script type="application/ld+json" dangerouslySetInnerHTML={{__html:JSON.stringify(breadcrumb)}}/>
  <BlogBreadcrumb/><header className="blog-heading"><span className="sv-kicker">Servonas resources</span><h1>Rental business guides</h1><p>{description}</p></header>
  <section aria-labelledby="blog-latest"><h2 id="blog-latest">Latest articles</h2><BlogCards articles={blogArticles}/></section>
 </div></main>;
}
