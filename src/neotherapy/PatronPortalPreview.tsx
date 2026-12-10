import {useState} from 'react'
import './neotherapy.css'

type Role = 'client' | 'neotherapist'
const clientSections = ['Daily program','Appointments','Private journal','Progress','Subscription','Assigned Neotherapist'] as const
const providerSections = ['Client roster','Scheduling','Session management','Apprenticeship verification','Service revenue','Professional performance'] as const

// Isolated demonstration only. Never use this role switch for authorization.
export function PatronPortalPreview(){
 const [role,setRole]=useState<Role>('client')
 const [section,setSection]=useState<string>(clientSections[0])
 const [day,setDay]=useState(1)
 const sections=role==='client'?clientSections:providerSections
 function switchRole(next:Role){setRole(next);setSection(next==='client'?clientSections[0]:providerSections[0]);setDay(1)}
 return <div className="nt-shell">
  <aside className="nt-side"><h2>Neotherapy™</h2><p>Prototype • synthetic data only</p><nav aria-label="Preview role">
   <button aria-pressed={role==='client'} onClick={()=>switchRole('client')}>Client preview</button>
   <button aria-pressed={role==='neotherapist'} onClick={()=>switchRole('neotherapist')}>Neotherapist preview</button>
  </nav><nav aria-label="Portal sections">{sections.map(s=><button key={s} aria-pressed={section===s} onClick={()=>setSection(s)}>{s}</button>)}</nav></aside>
  <main className="nt-main"><header><div><p>NOOLOGIST PATRON PROGRAM</p><h1>{role==='client'?'My Neotherapy':'Professional Suite'}</h1></div><span>NOT LIVE</span></header>
  <section className="nt-card"><h2>{section}</h2>
  {role==='client'&&section==='Daily program'?<><label htmlFor="patron-day">Preview day {day} of 30</label><input id="patron-day" type="range" min={1} max={30} value={day} onChange={e=>setDay(Number(e.target.value))}/><p>Guided activities and voluntary reflection. Preview selection does not record completion.</p></>:null}
  {role==='client'&&section==='Subscription'?<p>Proposed price: $288 per month. Checkout disabled.</p>:null}
  {role==='client'&&section==='Progress'?<p>Example: 12 of 30 days completed. Not a clinical outcome.</p>:null}
  {role==='neotherapist'&&section==='Service revenue'?<p>Illustrative gross billings: 10 clients × $288 = $2,880/month. Not earnings or guaranteed income.</p>:null}
  {role==='neotherapist'&&section==='Apprenticeship verification'?<p>Verification pending. Completed apprenticeship and active authorization must be confirmed by trusted records.</p>:null}
  {['Appointments','Scheduling','Client roster','Session management','Private journal','Assigned Neotherapist','Professional performance'].includes(section)?<p>Not connected. No real records, booking, journal entry or performance data accepted.</p>:null}
  <p className="muted">No live identity, storage, payments or client services. Do not enter personal information.</p></section></main>
 </div>
}
