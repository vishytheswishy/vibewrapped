import {demoStory} from "../../../lib/demo.ts";
import {onlyScenes} from "../../../lib/story.ts";
import {Story} from "../../../story/Story.tsx";
export default async function Demo({searchParams}:{searchParams:Promise<{v:string}>}){
 const {v}=await searchParams;
 let s=demoStory();
 if(s.main?.[0])s.main[0].model="An unusually really really long model name plus its version";
 if(s.time)s.time.hours=191;
 if(s.marathon)s.marathon.active=32880;
 if(s.cook)s.cook.seconds=32880;
 if(s.tools?.[0])s.tools[0].uses=102966;
 if(s.books)s.books.output=65160000;
 if(s.swarm)s.swarm.together=63;
 if(s.streak)s.streak.days=19;
 if(s.manners)s.manners.interruptions=31;
 if(s.words){s.words.top[0]={word:"immediately",count:3487};s.words.swears=0;}
 if(s.legends){s.legends.lines=109046;s.legends.legends=109046/s.legends.par;}
 if(s.today){s.today.you.lines=1983;s.today.field.unshift({name:"Peter Steinberger",login:"steipete",known:"",language:"TypeScript",commits:0,lines:14000})}
 if(s.cooked){s.cooked.percent=v==="null"?(null as unknown as number):Number(v)||1086;s.cooked.kind="Generational Prompter";s.cooked.line="Writes no code. Writes to the thing that writes the code, constantly."}
 if(v==="12000"||v==="null")s=onlyScenes(s,["words","cooked"]);
 return <Story story={s} sharing={{year:2026,text:"fixture"}}/>;
}
