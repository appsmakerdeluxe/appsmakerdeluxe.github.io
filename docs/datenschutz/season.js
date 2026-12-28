
(function(){
var themes=['winter','spring','summer','autumn','christmas','new-year','easter','halloween'];
var preview=typeof location!=='undefined'?new URLSearchParams(location.search).get('theme'):null;
if(preview==='standard'){document.documentElement.removeAttribute('data-season');return;}
if(preview&&themes.indexOf(preview)!==-1){document.documentElement.dataset.season=preview;return;}
var parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Berlin',year:'numeric',month:'numeric',day:'numeric'}).formatToParts(new Date());
function part(k){return Number(parts.find(function(p){return p.type===k}).value)}
var y=part('year'),m=part('month'),d=part('day');
var a=y%19,b=Math.floor(y/100),c=y%100,e=Math.floor(b/4),f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-e-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*(b%4)+2*i-h-k)%7,n=Math.floor((a+11*h+22*l)/451),v=h+l-7*n+114;
var easter=Date.UTC(y,Math.floor(v/31)-1,v%31+1);
var delta=(Date.UTC(y,m-1,d)-easter)/86400000;
var theme=(m===12&&d<=28)||(y===2026&&m===11&&d===30)?'christmas':(m===12&&d===31)||(m===1&&d<=3)?'new-year':m===10&&d>=25?'halloween':delta>=-2&&delta<=1?'easter':m>=3&&m<=5?'spring':m>=6&&m<=8?'summer':m>=9&&m<=11?'autumn':'winter';
document.documentElement.dataset.season=theme;
})();
