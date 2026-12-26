// Points have no exchange value. One payer's shortfall is never charged to a different seat.
export const OPENING_CHIPS=100;
export function settleLedger(before,nominal,winner){
 if(before.length!==4||before.some(x=>!Number.isSafeInteger(x)||x<1)||before.reduce((x,y)=>x+y,0)!==400)throw Error('积分账目异常');
 if(nominal.length!==4||nominal.some(x=>!Number.isSafeInteger(x))||nominal.reduce((x,y)=>x+y,0)!==0||
    !(winner===null||Number.isInteger(winner)&&winner>=0&&winner<4)||
    nominal.some((d,i)=>i===winner?d<0:d>0)||winner===null&&nominal.some(Boolean))throw Error('计分凭证异常');
 const delta=before.map((balance,i)=>i===winner?0:-Math.min(balance,-nominal[i])||0);
 if(winner!==null)delta[winner]=-delta.reduce((a,b)=>a+b,0)||0;
 const after=before.map((balance,i)=>balance+delta[i]),zeroSeats=after.flatMap((v,i)=>v===0?[i]:[]);
 const ranks=after.map(b=>1+after.filter(n=>n>b).length);
 return {before:[...before],nominal:[...nominal],delta,after,zeroSeats,ranks,total:after.reduce((a,b)=>a+b,0)};
}
