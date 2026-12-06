import { forwardRef, useEffect, useRef, useState, type InputHTMLAttributes } from "react";

function display(value: InputHTMLAttributes<HTMLInputElement>["value"], showZero: boolean) {
  if(value===undefined||value==="")return "";
  if(!showZero&&Number(value)===0)return "";
  return String(value).replace(/^(-?)0+(?=\d)/,"$1");
}

/** Keeps an empty edit empty even when an older numeric model coerces it to zero. */
export const NumberInput=forwardRef<HTMLInputElement,InputHTMLAttributes<HTMLInputElement>&{showZero?:boolean}>(function NumberInput({value,onChange,type="number",showZero=false,...props},ref){
  const [draft,setDraft]=useState(()=>display(value,showZero));
  const emitted=useRef(false), previous=useRef(value);
  useEffect(()=>{
    if(emitted.current){
      emitted.current=false;previous.current=value;
      if(draft!==""&&Number(draft)!==Number(value))setDraft(display(value,showZero));
      return;
    }
    if(previous.current!==value){previous.current=value;setDraft(display(value,showZero));}
  });
  return <input {...props} ref={ref} type={type} value={type==="number"?draft:value} onChange={event=>{
    if(type==="number"){
      const field=event.currentTarget||event.target;
      const next=field.value.replace(/^(-?)0+(?=\d)/,"$1");
      if(field.value!==next)field.value=next;
      emitted.current=true;setDraft(next);
    }
    onChange?.(event);
  }} />;
});
