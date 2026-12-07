import {useState} from "react";
import {StatementImport} from "../components/StatementImport";
import type {FinanceLedger} from "./model";
import type {LedgerAction} from "./actions";
import {SelectField} from "./LedgerPrimitives";
import {LedgerImportReview} from "./LedgerImportReview";
export function LedgerStatementImport({ledger,start,end,onSave,choices=ledger,commitmentIds=[]}:{ledger:FinanceLedger;start:string;end:string;onSave:(actions:LedgerAction[])=>void;choices?:FinanceLedger;commitmentIds?:string[]}){
 const [accountId,setAccountId]=useState("");
 return <StatementImport triggerLabel="Bulk Upload" cycle={{id:`statement:${start}`,month:end.slice(0,7),start,end}} existing={[]} onSave={()=>{throw Error("Review transaction types before importing.");}}
  settings={<SelectField label="Default account" value={accountId} onChange={setAccountId} options={choices.accounts.filter(a=>!a.closedOn&&["bank","cash","wallet","credit"].includes(a.kind))} required={false} empty="Choose for each row"/>}
  renderReview={(rows,onComplete,onBack)=><LedgerImportReview rows={rows} ledger={ledger} choices={choices} defaultAccountId={accountId} start={start} end={end} commitmentIds={commitmentIds} onSave={onSave} onComplete={onComplete} onBack={onBack}/>}/>;
}
