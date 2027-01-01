/* Original vector artwork for unnumbered, mainland Chinese table tiles. */
(()=>{'use strict';
const nums='一二三四五六七八九',green='#0c5637',red='#c51426',blue='#1c293f',cream='#fff9ea',ns='http://www.w3.org/2000/svg';
window.tileNames=Array.from({length:34},(_,i)=>i<27?nums[i%9]+['万','筒','条'][i/9|0]:['东风','南风','西风','北风','红中','发财','白板'][i-27]);
const circ=(cx,cy,r,c)=>'<circle cx="'+cx+'" cy="'+cy+'" r="'+r+'" fill="'+c+'"/>';
const pth=(d,a)=>'<path d="'+d+'" '+a+'/>';

// A 64 × 84 face. Each of the nine rank cuts has its own proportions.
// The full-width lower stroke and the two short strokes share the same
// turned shoulder, like the deep black cuts on a 40 mm mechanical set.
const sweepingBar =
  'M10 0C19 0 30-2 40-3.6Q46-5 49-2.1C51-0.6 53 3 53 5.4Q53 6.9 51 5.8C42 1 36 2 25 4Q15 6.4 11 4.8C7.8 3.9 7 1 10 0Z';
const shortBar =
  'M20 0Q25 .2 30-3Q34-6.2 37-4.4Q40-3 43 .3Q44 1.9 42 1.6C36 .4 33 1 29 2.4Q23 4.1 20 1.6Q18 .1 20 0Z';
const atY = (y, path) => '<g transform="translate(0 ' + y + ')">' + pth(path, '') + '</g>';
const rankCuts = [
  atY(11.5, sweepingBar),
  atY(9, shortBar) + atY(20.8, sweepingBar),
  atY(5.6, shortBar) +
    atY(14.1, 'M21 0Q26 .4 30-2.2Q35-5.2 39-1.5L41 .8Q41.8 2.3 40 2Q35 .7 30 2.8Q24 4.4 21 1.8Q19 .2 21 0Z') +
    atY(22.9, sweepingBar),
  // 四 — three pierced counters under a curved top edge.
  pth(
    'M11.3 9Q12.1 6.4 15.9 8.2C21 6.4 31 3.7 39.7 3.6Q43.1 3.4 46 6L52.8 12.6Q53.8 14 51.3 14.3L48.4 15.1C44.8 21.6 41.7 25.8 36 26.2L34.5 23.2Q29 19.5 24.3 22.8Q24.8 26.8 22.5 27.4Q18 26 15.6 20.9L11.2 12Q10.4 10.2 11.3 9Z M17 12.1Q19 17.4 21 18.9Q23.7 16.9 23.7 10.2Z M28.5 8.8L27.6 16.5L32.1 16L33.4 7.9Z M38.5 7.7Q40 11.8 36.7 16.8L38.6 20Q41.8 19 44.4 11.8Q43.4 9 38.5 7.7Z',
    'fill-rule="evenodd"',
  ),
  // 伍 — broad shoulder on the left, separate head and foot on 五.
  pth(
    'M19 1.7Q20 0 23.4 2.9Q26.1 5.2 25.1 7.3L22 11.3Q24 12.4 23.4 15.8L22.4 26.3Q22.2 30 19.5 28.2Q16.8 26.5 17.4 23L17.5 17Q12 22.2 8.8 22Q7.4 21.6 9.8 19.1C15.7 12.6 19 7.4 19 1.7Z',
    '',
  ) +
    pth(
      'M27 6Q31.2 5.5 35 2.3Q37 1 39 2L43.2 5Q45 6.6 42.6 7L35.7 8Q37.2 9.5 34.9 12.4L39.2 11.3Q41.5 10 45.6 14.7Q46.1 15.7 43 16.2L40.8 19Q48 17 51 19.5Q53.8 21.1 54 25Q54.4 26.4 52.6 25.7C44.8 21.2 35.2 23.1 27.5 24.6Q23.7 25 22.9 20.6L26.9 19.9L28.4 16.3Q25.3 16.7 25.4 13.5L29.9 12.7L30.8 9.5Q27.4 9.5 26.3 7.4Z M33.15 15L31.4 20.7L37.5 20L39.1 14.2Z',
      'fill-rule="evenodd"',
    ),
  pth(
    'M26 4L30 1Q31 .1 32 1L37 5L35 8Q42 7.6 46 6Q49 5.5 53 11.6Q54.4 14 51.3 13.4Q44 11 33 12.4L16 15.3Q10.6 16.2 9.5 11.9Q9 10.2 12.2 10L28.4 8.4Q28.6 6.2 26 4Z M24 15Q27 15 30 19Q31 20.2 29.5 21.3Q20.2 29.8 14 29Q12.2 28.6 14.4 26.5Q19.8 21.7 24 15Z M33 16Q40 14 45.7 18Q51 21.3 49 27.3Q47.6 30.1 44 26.6Q39.7 21 33 17.3Z',
    '',
  ),
  pth(
    'M20.7 5.2L24.6 1Q26 0 27.2 1.4L32.8 6L30.1 8.4L29.6 13.2Q34.5 10.6 39.5 7Q43.8 3.4 49.6 8.4Q54.3 12.2 50.6 13.1C43 11.5 38.4 14 30 18Q30.9 22.9 35 22L41.4 20Q45.5 18.3 49.2 23.3Q51.6 26.1 48.5 27C36.3 29 26.3 27.4 24.1 21.8Q16.4 28.4 9.4 27.5Q8.2 26.8 10.5 25Q17 20.1 23 16.9L23.2 7.1Z',
    '',
  ),
  pth(
    'M19.7 10Q21.3 9 23.4 12L28 17Q29 19 25.8 19Q16 28 8.1 27Q6.7 26.7 9.1 25.1C15.6 20.5 18.9 16.5 19.7 10Z M23.5 6.2Q28 1 31 3.4L41.8 15.3Q46.7 20.2 55.1 21.2Q58.2 21.9 54.3 24.1C47.3 27.5 40.9 27.4 36.3 21.8L27.6 9Q26.3 7.5 23.7 7.4Z',
    '',
  ),
  pth(
    'M19 2Q21.7 .6 25 2.8Q29.2 5.5 30.3 9.7L35.8 8L39.1 4.4Q40 3.4 42 4.7L47 8.3Q48.4 9.4 46.8 10.7C42.7 13.7 38.2 21.1 40.7 22.2Q43.1 23.3 46 21.4L48.2 14.8Q49.1 12.1 50.6 15.4Q51.5 20.5 55 23Q57 25.3 53.7 26.1C49 27.5 35.5 28.5 33.3 25.2Q31 21.8 36.5 12.3L29 14.2Q22 27.7 10 29Q8.1 28.9 10.1 27C15.9 22.9 18.7 18.1 20 15.4Q12.2 17 10.7 11.8Q10 10.2 13.3 10.5L22.4 10.3Q22.5 6.9 19 3.5Z',
    '',
  ),
];

const myriad =
  pth(
    'M24 33Q25 31 27.5 31L27 36L32.4 35Q34.8 34 34.5 30.6Q35.1 29.4 37 31.2L42.4 35Q44.2 36.7 41.8 37.2L37 37.4L36.2 39.7Q40.7 39.4 42 42L25.8 44.5Q21 45 20 42Q24.5 42.1 30.8 40.3L31.8 38.3L24.3 40Q20 40 24 33Z',
    '',
  ) +
  pth(
    'M18.6 46.9Q21 46.4 23 46.6L38 44.1Q39.6 43.6 42 45.1L47.5 49Q48.5 50.3 45.4 50.7L42.9 51L43.1 56.7L32.8 58.5L24.4 60Q22.5 59.6 22 56.7Z M24.6 49.3L25.4 52.1L30 51.5L29.9 48.4Z M34.4 47.9L34.6 50.7L39.4 49.9L38.8 47.2Z M26.2 54.4L27 56.7L30.3 56.2L30 53.8Z M34.6 53.2L34.5 55.5L39 54.7L39.5 52.4Z',
    'fill-rule="evenodd"',
  ) +
  pth(
    'M30 57.3L34.6 56.6L34.2 65.2L37.4 64.2L36 62.6Q42 62.3 42.7 65.2Q43.1 67.3 40.6 68.5L37.7 67.1L30 69.1Q27.5 69.6 27.2 66.8L30 65.9Z',
    '',
  ) +
  pth(
    'M6.2 63.7L12.8 63.4L44.1 58.1Q47.8 57.2 50.8 59.2L57.1 65.2Q58.7 67.1 53.9 66.7L51.4 67Q48.7 73.3 39 79Q38 79.7 37.9 77.5Q37.1 73.5 33.2 69L39.3 71.4Q44.9 69.4 45.9 62.8Q45 61.1 41.7 61.7L25 64.1Q28 70.9 25.6 76Q24.9 77.6 22.6 75Q19.1 70.6 19.5 66Q11 68.7 6.5 65.2Z',
    '',
  );

// One lit edge and a darker rim give the inlaid pigment depth at hand size.
const ink = ['#141523', '#070b19'];
const cinnabar = ['#c11624', '#a4091b'];
const malachite = ['#065238', '#003c26'];
function enamel(cut, [pigment, edge]) {
  return `<g stroke-linejoin="round"><g transform="translate(0 .54)" fill="#fffaf1" stroke="#fffaf1" stroke-width=".62">${cut}</g><g fill="${pigment}" stroke="${edge}" stroke-width=".36">${cut}</g></g>`;
}
function wanFace(t) {
  // Low, broad ranks leave enough ivory around 伍、六、九 at discard scale.
  const rank = '<g transform="translate(1.3 1.15) scale(.965 .914)">' + rankCuts[t] + '</g>';
  return enamel(rank, ink) + enamel(myriad, cinnabar);
}

function coin(x,y,r,color){return '<g data-unit="dot">'+circ(x,y,r,color)+circ(x,y,r*.79,cream)+circ(x,y,r*.67,color)+circ(x,y,r*.47,cream)+circ(x,y,r*.35,color)+circ(x,y,r*.13,cream)+'</g>'}
function grandCoin(){let petals='';for(let j=0;j<12;j++){const a=j*30;petals+='<g transform="rotate('+a+' 32 42)"><ellipse cx="32" cy="24.3" rx="3.05" ry="6" fill="'+cream+'" stroke="'+green+'" stroke-width="1.7"/><circle cx="32" cy="22.2" r="1.45" fill="'+green+'"/></g>'}
return '<g data-unit="dot">'+circ(32,42,29,green)+circ(32,42,26,cream)+circ(32,42,24.3,green)+circ(32,42,22.6,cream)+petals+circ(32,42,11,green)+circ(32,42,9.5,cream)+circ(32,42,9,red)+pth('M32 36v12m-6-6h12m-10.4-4.4 8.8 8.8m0-8.8-8.8 8.8','stroke="'+cream+'" stroke-width="1.35" stroke-linecap="round"')+circ(32,42,2.3,cream)+'</g>'}
const dotLayout=[null,[],[[32,21,blue],[32,63,green]],[[18,20,green],[32,42,red],[46,64,green]],[[16,22,green],[48,22,green],[16,62,green],[48,62,green]],[[15,18,green],[49,18,green],[32,42,red],[15,66,green],[49,66,green]],[[18,14,green],[46,14,green],[18,42,red],[46,42,red],[18,70,red],[46,70,red]],[[11,10,green],[30,18,green],[49,26,green],[17,48,red],[47,48,red],[17,70,red],[47,70,red]],[[19,12,blue],[45,12,blue],[19,32,blue],[45,32,blue],[19,52,blue],[45,52,blue],[19,72,blue],[45,72,blue]],[[12,16,green],[32,16,green],[52,16,green],[12,42,red],[32,42,red],[52,42,red],[12,68,blue],[32,68,blue],[52,68,blue]]];
const dotR=[0,27,17.8,13.5,12.9,11.8,12.1,10.0,9.85,9.55];
function bamboo(x,y,s,col,ang=0){
 const outline='M0-14.7C5.2-14.7 6.4-11.3 5.3-6.8L4.65-3Q7 0 4.65 3L5.3 6.8C6.4 11.3 5.2 14.7 0 14.7S-6.4 11.3-5.3 6.8L-4.65 3Q-7 0-4.65-3L-5.3-6.8C-6.4-11.3-5.2-14.7 0-14.7Z';
 return '<g data-unit="bamboo" transform="translate('+x+' '+y+') rotate('+ang+') scale('+s+')">'+
  pth(outline,'fill="'+col+'"')+
  pth('M0-11V-3M0 3V11','fill="none" stroke="'+cream+'" stroke-opacity=".85" stroke-width="1.7" stroke-linecap="round"')+
  circ(0,0,1.15,cream)+'</g>'
}
const bams=[null,[],[[32,23,1.27,green],[32,62,1.27,green]],[[32,16,1.05,green],[18,61,1.05,green],[46,61,1.05,green]],[[16,22,1.16,green],[48,22,1.16,green],[16,62,1.16,green],[48,62,1.16,green]],[[14,18,.96,green],[50,18,.96,green],[32,42,.96,red],[14,65,.96,green],[50,65,.96,green]],[[12,22,1.03,green],[32,22,1.03,green],[52,22,1.03,green],[12,62,1.03,green],[32,62,1.03,green],[52,62,1.03,green]],[[32,13,.78,red],[12,43,.84,green],[32,43,.84,green],[52,43,.84,green],[12,67,.80,green],[32,67,.80,green],[52,67,.80,green]],[[11,22,.74,green,-25],[25,24,.74,green,30],[39,24,.74,green,-30],[53,22,.74,green,25],[11,62,.74,green,25],[25,60,.74,green,-30],[39,60,.74,green,30],[53,62,.74,green,-25]],[[12,15,.79,green],[32,15,.79,red],[52,15,.79,green],[12,42,.79,green],[32,42,.79,red],[52,42,.79,green],[12,69,.79,green],[32,69,.79,red],[52,69,.79,green]]];
// Traditional 1-bamboo: carved linework, side-facing narrow bird, red eye,
// two long tapered feathers and an oblique perch. Drawn as original vectors.
function sparrow(){
 const line='fill="none" stroke="'+green+'" stroke-width="2.9" stroke-linecap="round" stroke-linejoin="round"';
 return '<g data-unit="bird">'+
  pth('M15 16L24 14Q27 8 33 9C41 10 43 15 53 12Q50 16 44 16Q49 25 41 30L38 33M24 14L23 22Q24 30 30 31',line)+
  pth('M23 15L11 17 23 20Z','fill="'+green+'"')+
  circ(32.5,19,4.3,red)+circ(32.5,19,1.05,cream)+
  pth('M23 25C15 20 14 31 19 41L26 47C28 58 34 70 42 78L38 52L46 65L42 40C47 35 47 29 44 27M23 34L25 39M29 34L31 39M35 33L36 38M28 45L36 69M37 46L41 55',line)+
  pth('M12 42L21 49L52 37M8 55L19 50M26 44V40M34 44V40M46 41L54 42',line)+
  '<circle cx="10" cy="40" r="3" '+line+'/><circle cx="54" cy="36" r="3" '+line+'/></g>';
}
// Four connected carved bamboo elements per row; upper W, lower M.
// Outer stem endpoints are distinct and the central pair has a genuine continuous join.
function eightBamboo(){
 const row=[
  'M11 10.5Q9.6 14.1 11 18.6L11 24Q9.6 29 11 34Q11.5 35 13 33.2',
  'M13 33.2L29.5 18.2Q32 15.1 34 18',
  'M34 18L51 33.2Q52.6 35 53 34',
  'M53 34Q54.5 29 53 24L53 18.6Q54.5 14.1 53 10.5'
 ];
 const rows='M11 10.5Q9.6 14.1 11 18.6L11 24Q9.6 29 11 34Q11.5 35 13 33.2L29.5 18.2Q32 15.1 34 18L51 33.2Q52.6 35 53 34Q54.5 29 53 24L53 18.6Q54.5 14.1 53 10.5';
 const group=()=>row.map(d=>'<g data-unit="bamboo">'+pth(d,'fill="none" stroke="'+green+'" stroke-width="9.5" stroke-linecap="round" stroke-linejoin="round"')+'</g>').join('')+
 pth(rows,'fill="none" stroke="'+cream+'" stroke-width="2.05" stroke-linecap="round" stroke-linejoin="round"');
 return group()+'<g transform="translate(0 84) scale(1 -1)">'+group()+'</g>';
}
const back=pth('M32 5L57 42 32 79 7 42Z M32 14L50 42 32 70 14 42Z','fill="none" stroke="#c2a76f" stroke-width="1.7"')+pth('M32 24L35 35 43 31 38 42 46 47 35 48 32 60 29 48 18 47 26 42 21 31 29 35Z','fill="#b69b67"');

// Custom wind and dragon silhouettes in the same 64 × 84 grid.
// The counters in 東, 中 and 西 are left open even in the small discard view.
const windCuts = [
  // 東
  pth(
    'M25 12L31 5Q33 3 34.6 6Q36.2 9.6 41 11.8Q42.5 13.3 37.7 14.4L35 15.4L34.7 57Q34.8 71 31 76Q30 78 28.6 75.5Q27 70.8 19.2 65.3L27.8 67.3Q29.2 60.6 28.3 49L28.2 15.5L24.8 14.2Z',
    '',
  ) +
    pth(
      'M12.9 22Q22.8 22.5 32.3 19.7L43.3 15.9Q46 15.3 49.5 20.1Q51 21.9 47 21.6L35 23.8L19.4 26Q14.4 26 12.9 22Z',
      '',
    ) +
    pth(
      'M9.9 28Q13.7 27.9 17.4 29.6Q27 29.4 42.5 25Q47.7 23.4 54 30.1L49.1 33.5Q47 44.1 41.9 48.7Q39.7 51.1 37 46.1Q28.3 45.4 21.2 48.6L20.4 51.7Q17 49.5 15 44Z M17.8 33.5L20 44L25.6 42Q34.6 39.3 40.4 41.8L43.5 29.5L24.3 33.3Z',
      'fill-rule="evenodd"',
    ) +
    pth(
      'M18.4 37.5Q29 36 37 33.2Q39.8 32.5 43 36Q33 37.8 22 40.4Z M28 43.8L32.9 48.3C24.3 55.7 13.8 60.8 3.9 60.6Q1.8 60.4 4.1 59.1Q20.7 50 28 43.8Z M34.2 42Q47 54 61 55.6Q64 56 60 57.6C45 63.4 42 57.8 32 47.5Z',
      '',
    ),
  // 南
  pth(
    'M22 16L27 9Q28 6 30 8Q34 11 40 14Q41.2 15.5 34.7 17.7L31.9 34L26.3 35.5L27 17.9Z M15 24Q27.4 23.6 39.8 19.2Q44 17.5 48 23.5Q49.2 25 45 25Q36 25 23 28.1Q18 28.5 15 24Z',
    '',
  ) +
    pth(
      'M6 35.1Q11 38 19.6 36L41.7 31.2Q47.2 29.8 51.2 33.7L58 38.4L52.9 39.8C49.8 54.2 51.9 66.6 38 72.9Q36.8 74.2 36.2 71.6Q35 66.8 29.3 62L37.6 64.2C44.5 60.9 43.9 45.5 45.3 36.5Q38 36 15.1 41L16.4 61Q16.9 68.9 13.4 66Q9.5 62 9.9 53Z',
      '',
    ) +
    pth(
      'M16.4 30.5Q23 31 24.9 35.5L23.6 39Q16.7 38.3 16.4 30.5Z M19.5 41.1Q24 40.2 27.4 45.7Q28.7 49 25.3 48.4Q21.5 47 19.5 41.1Z M35.3 36.8Q42 39.6 40.8 40.9L31.7 48L28.6 47.3Z',
      '',
    ) +
    pth(
      'M17.8 48.4Q28 48.3 34.2 45Q37.6 43.7 40.7 48.3Q30 50.8 21.8 52.1Z M17.4 56Q25.2 55.4 35.3 51.9Q38.5 51.4 40.9 55.8L21 60.3Z M26.4 49.2L32.5 48.7L31.2 60.9Q30.7 65.6 28 67.9Q25.5 62 26.4 49.2Z',
      '',
    ),
  // 西
  pth(
    'M17 18.4Q27.3 18 35 11Q37 9.3 40 11.1L47 17.9Q48.6 19.8 44.5 19Q38 17.4 30.7 21Q22.4 24.8 17 18.4Z M6.2 39Q11 39.7 17.6 37.3L43 31.8Q46 30.7 51.4 34.6L58.6 39.6Q60 41.3 53.2 41.7Q51.8 57 41.7 68.1Q39 70.8 38.1 65.6L36.7 62.6Q27.6 61.8 22 65.5L21 69Q15.7 66 14.4 60.5Q10.9 45.3 6.2 39Z M16 42.1Q17.1 52.2 21 59.8Q31 55.3 40.3 58.4Q44.4 50.7 46.5 37.2Z',
    'fill-rule="evenodd"',
  ) +
    pth(
      'M18.1 30L22.2 24.7L28.7 30Q30.1 31.4 27.3 34.1Q26.7 49.2 17.6 54.8Q22.2 43 21.3 31.9Z M28.3 26.2L34 20.7Q36.2 26.8 41 28L36.7 31.4L35.1 45.4Q38.4 44 40.6 46.5L42.7 50.2Q35.7 52.7 31.6 49.4Q29.4 46.7 31 39.8L31.7 29.4Z',
      '',
    ),
  // 北
  pth(
    'M11.7 35L17.4 27Q20 30.1 24.6 33.6L22 37.1L22.5 57.8Q22.9 67.1 19 71.2Q17.8 72.2 17.3 69.8L16.7 37Z M8 42.1Q10 40.2 13 44L19 49Q21.4 52.1 16 51.2Q8.4 49.8 8 42.1Z M5.5 61.1Q13.1 61.6 19 53L19 60.7L12.7 67.4Q10.8 69 5.5 63.4Z',
    '',
  ) +
    pth(
      'M27.7 18L35.8 7.8Q37 7 38.4 10.6Q40.8 17.2 47.4 18Q52 20.4 39.5 20.8L38.5 46.3Q38.7 62.4 47 61.3Q52.1 60.8 55.3 57.7Q57 57.2 59 65.5Q59.3 69 50.4 68.9C39 69 32.2 62.2 32.3 48.6L32.5 20.1Z M21 47.1L33.9 31L33.8 40.1L21 51Z M46.7 33.2Q53.1 38 54.6 42.1Q49.7 47.1 36.7 48.5L36.5 44.8Q44.6 42 46.7 33.2Z',
      '',
    ),
];

const redDragon =
  pth(
    'M20.7 12.3Q28.6 9.4 31.3 3Q32 2 33.3 4.2Q36.1 10.1 44.3 12.3L36.1 15.9L34.5 70Q33.6 78.6 31.5 80Q29.2 79.2 28.4 68.4L27 15.8Z',
    '',
  ) +
  pth(
    'M5.9 29.9Q11 28.6 15.8 30.3L40.2 25.7Q46.1 23.8 50 27.8L58.6 35.9L53.1 36.8Q47.8 49.9 40.4 50.5L36.8 48.2Q27.7 47.5 22.5 51.6L21.5 55.1Q16 55.7 13 46.7Z M16.1 35L20.2 45.6Q28 41 40.5 43.3Q44.9 39.4 45.2 31.3Z',
    'fill-rule="evenodd"',
  );
const greenDragon =
  pth(
    'M6 19Q15.9 16.1 20 10Q22 8 23.2 11.4L25.6 17.2Q24.9 25.5 17.2 35.3Q10.3 46.5 3 48.3Q12 36.7 17 23.8L11.9 24.3Z M3.5 27Q9 27.5 14.5 32L12.5 36.5Q6.4 35 3.5 27Z',
    '',
  ) +
  pth(
    'M27.5 6.2Q34.7 7.3 38 14L42.6 10Q48.5 15.5 46.9 17.4L39.9 20.1L43 23.9L50.7 19.9L54.1 25.8L48.4 28.4L62.5 36.6Q56.2 39.9 51 38.5Q39 30.3 27.5 6.2Z',
    '',
  ) +
  pth(
    'M20 35.9Q23.5 31.2 29.2 30.9L33 33.5L30.5 41L22 42L19.4 49L26.7 46.3Q32 44.8 30.9 51.2C28.3 63.7 24.6 72.2 15 77.4Q14.6 70.6 9.5 65.9L17 67.6Q22.9 63.3 24.4 52.2L14.2 55.2L13.2 50.4L18.4 39.7L25.3 38.7L25.9 36.1Z',
    '',
  ) +
  pth(
    'M32.1 47.5Q35.3 45.8 35.8 39.6L34.2 36.6L40.1 33.8L48 37.1L46.7 42.6L52.2 40.8L55 46Q47.3 48.7 41.2 46.1L41.5 38.8Q39.7 46.5 32.1 47.5Z M33 51.4L47.7 49.1L52.9 53Q49.2 59.5 43.6 64.3L52.4 73.3Q50.4 76.9 45.2 73.9L39.4 68.3Q33.2 73.3 25.1 75Q32 68.9 36.4 64L31.2 56L36.2 57.1L40 60L44 54.3L34.6 55.1Z',
    '',
  );

const honorCuts = [...windCuts, redDragon, greenDragon];
const honorScales = [0.916, 0.94, 0.93, 0.91, 0.94, 0.94];
function honorFace(t) {
  const index = t - 27;
  const paint = t === 31 ? cinnabar : t === 32 ? malachite : ink;
  return `<g transform="translate(32 42) scale(${honorScales[index]}) translate(-32 -42)">${enamel(honorCuts[index], paint)}</g>`;
}

function art(t){
 if(t<0)return back;
 if(t<9)return wanFace(t);
 if(t<18){const n=t-8;return n===1?grandCoin():dotLayout[n].map(([x,y,c])=>coin(x,y,dotR[n],c)).join('')}
 if(t<27){const n=t-17;return n===1?sparrow():n===8?eightBamboo():bams[n].map(a=>bamboo(...a)).join('')}
 if(t===33)return pth('M9 9H55V75H9Z M13 13H51V71H13Z','fill="none" stroke="'+blue+'" stroke-width="2.6" stroke-linejoin="miter"')+[0,1,2,3].map(i=>'<g transform="translate('+(i%2?55:9)+' '+(i>1?75:9)+') scale('+(i%2?-1:1)+' '+(i>1?-1:1)+')">'+pth('M0 12V0H12 M3 9H8V4H12','fill="none" stroke="'+blue+'" stroke-width="1.1"')+'</g>').join('');
 return honorFace(t);
}
const cache=Array.from({length:35},(_,i)=>art(i-1));
window.JCTileArt=t=>cache[(t>=0&&t<=33?t:-1)+1];
// A concealed kong always shows one tile identity; the other three are physically face-down.
window.JCMeldFace=(kind,t,index)=>kind==='an' && index!==0 ? -1 : t;
window.tileFace=t=>'<svg xmlns="'+ns+'" aria-hidden="true" viewBox="0 0 64 84">'+(t<0?'<rect width="64" height="84" rx="4" fill="#285b56"/>':'')+window.JCTileArt(t)+'</svg>';
})();
