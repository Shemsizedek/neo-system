const BPS = 10000n;
const CES_LEVY_BPS = 9n; // 0.09% only on eligible CES mutual-credit transactions
const units = (v, field) => {
  if (typeof v !== 'string' && typeof v !== 'bigint' && !Number.isSafeInteger(v)) throw new TypeError(field + ' must be integer smallest units');
  const s = String(v); if (!/^(0|[1-9]\\d*)$/.test(s)) throw new TypeError(field + ' must be a non-negative integer'); return BigInt(s);
};
const str = v => v.toString();
const required = (v, field) => { if (typeof v !== 'string' || !v.trim()) throw new TypeError(field + ' required'); return v.trim(); };
export const TOKENOMICS_POLICY = Object.freeze({
  nomni: { asset: 'NOMNI', supply: '900000000', divisible: false, role: 'INDEPENDENT_MARKET_INDEX', wageSettlement: false },
  worldCurrency: { symbol: '∞', standardizedLaborHour: '33', tenMinuteBenchmark: '1', cesLevyBps: '9' },
  crownChain: { role: 'CONTRIBUTION_AND_PAYMENT_EVIDENCE', storesPersonalData: false },
  recruitmentCompensation: false
});
export function quoteClientService({serviceCode,currency,directCost,memberLabor,operatingReserve,operatingMargin}) {
  required(serviceCode,'serviceCode'); required(currency,'currency');
  const parts = Object.fromEntries(Object.entries({directCost,memberLabor,operatingReserve,operatingMargin}).map(([k,v])=>[k,units(v,k)]));
  const total = Object.values(parts).reduce((a,b)=>a+b,0n);
  return {serviceCode,currency,components:Object.fromEntries(Object.entries(parts).map(([k,v])=>[k,str(v)])),quotedTotal:str(total),status:'DRAFT_QUOTE',pricing:'COST_PLUS_EXPLICIT_COMPONENTS'};
}
export function calculateRevenueWaterfall(i={}) {
  const currency=required(i.currency,'currency'), gross=units(i.grossCollected,'grossCollected');
  const refunds=units(i.refunds??'0','refunds'), taxes=units(i.taxesWithheld??'0','taxesWithheld'), fees=units(i.paymentFees??'0','paymentFees'), costs=units(i.directDeliveryCosts??'0','directDeliveryCosts'), member=units(i.acceptedMemberCompensation??'0','acceptedMemberCompensation'), reserve=units(i.operatingReserve??'0','operatingReserve');
  const deductions=refunds+taxes+fees+costs; if(deductions>gross) throw new RangeError('direct deductions exceed collected revenue');
  const available=gross-deductions; if(member>available) throw new RangeError('member compensation exceeds available collected revenue');
  const afterMembers=available-member; if(reserve>afterMembers) throw new RangeError('operating reserve exceeds remaining revenue');
  const retained=afterMembers-reserve;
  return {currency,status:'COLLECTED_REVENUE_WATERFALL',grossCollected:str(gross),deductions:{refunds:str(refunds),taxesWithheld:str(taxes),paymentFees:str(fees),directDeliveryCosts:str(costs)},availableAfterDirectDeductions:str(available),acceptedMemberCompensation:str(member),operatingReserve:str(reserve),neoRetainedOperatingRevenue:str(retained),balanced:gross===deductions+member+reserve+retained,fundingRule:'COLLECTED_REVENUE_ONLY',recruitmentCommissions:'PROHIBITED'};
}
export function calculateMemberEarnings({memberId,taskId,currency,acceptedUnits,ratePerUnit}) {
  required(memberId,'memberId'); required(taskId,'taskId'); required(currency,'currency'); const q=units(acceptedUnits,'acceptedUnits'), r=units(ratePerUnit,'ratePerUnit');
  if(q===0n||r===0n) throw new RangeError('accepted units and rate must be greater than zero');
  return {memberId,taskId,currency,acceptedUnits:str(q),agreedRatePerUnit:str(r),grossEarnings:str(q*r),earningBasis:'ACCEPTED_VERIFIED_WORK',status:'EARNED_PENDING_APPROVAL',recruitmentRelated:false};
}
export function calculateCesMutualCreditLevy({exchangeId,transactionAmount}) {
  required(exchangeId,'exchangeId'); const amount=units(transactionAmount,'transactionAmount'), levy=amount*CES_LEVY_BPS/BPS;
  return {exchangeId,transactionAmount:str(amount),levyRatePercent:'0.09',levyAmount:str(levy),currency:'WORLD_CURRENCY',appliesTo:'CES_MUTUAL_CREDIT_TRANSACTION_ONLY',doesNotApplyTo:['CUSTOMER_GROSS_REVENUE','FIAT_PAYROLL','BTC_MINING_REVENUE','NOMNI_INDEX_VALUE']};
}
export function createContributionEvidence({taskId,submissionId,acceptedAmount,currency,contentSha256}) {
  required(taskId,'taskId'); required(submissionId,'submissionId'); required(currency,'currency'); const amount=units(acceptedAmount,'acceptedAmount');
  if(typeof contentSha256!=='string'||!/^[a-f0-9]{64}$/i.test(contentSha256)) throw new TypeError('contentSha256 must be a SHA-256 hex digest');
  return {taskId,submissionId,acceptedAmount:str(amount),currency,contentSha256:contentSha256.toLowerCase(),evidencePurpose:'CONTRIBUTION_AND_EARNINGS_ATTESTATION',personalDataIncluded:false,chainStatus:'NOT_BROADCAST',paymentStatus:'NOT_SETTLED'};
}