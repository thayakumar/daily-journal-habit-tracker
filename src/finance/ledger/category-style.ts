import type { LedgerCategory } from "./model.ts";
export const CATEGORY_COLOURS=["#15803D","#C2410C","#1D4ED8","#BE185D","#0F766E","#7E22CE","#A16207","#475569"];
export const CATEGORY_EMOJIS=["🛒","🍽️","🚗","❤️","🩺","🛍️","🪙","📦","✨","📋","🔄","💼","🏦","🎁","💰","🏠","🎬","🎓","🐾","✈️"];
export function categoryAppearance(c: Pick<LedgerCategory,"name"|"emoji"|"color">){
 const match: [RegExp,string,string][]=[[/grocer|shopping/i,"🛒","#15803D"],[/food|dining/i,"🍽️","#C2410C"],[/transport|fuel|parking/i,"🚗","#1D4ED8"],[/family|support/i,"❤️","#BE185D"],[/health/i,"🩺","#0F766E"],[/large|purchase/i,"🛍️","#7E22CE"],[/fee|interest/i,"🪙","#A16207"],[/commitment/i,"📋","#C2410C"],[/subscription/i,"🔄","#0F766E"],[/lifestyle/i,"✨","#7E22CE"],[/rent|utilit/i,"🏠","#A16207"],[/insur/i,"🛡️","#0F766E"],[/entertain/i,"🎬","#BE185D"],[/salary/i,"💼","#15803D"],[/bank|hibah/i,"🏦","#1D4ED8"],[/gift/i,"🎁","#BE185D"]];
 const found=match.find(([pattern])=>pattern.test(c.name));
 const hash=[...c.name].reduce((sum,ch)=>sum+ch.charCodeAt(0),0);
 return {emoji:c.emoji?.trim()||found?.[1]||"📦",color:c.color&&/^#[0-9a-f]{6}$/i.test(c.color)?c.color:found?.[2]||CATEGORY_COLOURS[hash%CATEGORY_COLOURS.length]};
}
export function validCategoryAppearance(c: Pick<LedgerCategory,"emoji"|"color">){return (c.emoji===undefined||(typeof c.emoji==="string"&&c.emoji.trim().length>0&&c.emoji.length<=32))&&(c.color===undefined||(typeof c.color==="string"&&/^#[0-9a-f]{6}$/i.test(c.color)));}
