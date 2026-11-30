for (const key of [13, 27, 37, 38, 39, 40]) window.lampyrisTVKey(key);
if (dispatched.length !== 12 ||
    dispatched.map(event => event.which).join(',') !== '13,13,27,27,37,37,38,38,39,39,40,40' ||
    dispatched[0].type !== 'keydown' || dispatched[1].type !== 'keyup' ||
    dispatched[0].key !== 'Enter' || dispatched[2].key !== 'Escape' ||
    prefs.apple_tv_client !== 'lampyristv' ||
    prefs.navigation_type !== 'controll' ||
    prefs.keyboard_type !== 'lampa') {
    throw new Error('Unexpected remote input or Lampa preferences');
}
const assert = require('node:assert/strict');
Object.assign(prefs, {torrserver_auth:true, torrserver_url:'192.168.1.8:8090/base',
    torrserver_login:'test', torrserver_password:'a@b:c'});
const url = 'http://192.168.1.8:8090/base/stream/movie?link=x&index=1';
assert.deepEqual(window.lampyrisStreamCredentials(url), ['test','a@b:c']);
for (const wrong of [url.replace('8090','8080'), url.replace('/base','/other'), url.replace('index','x')])
    assert.equal(window.lampyrisStreamCredentials(wrong), null);
const L = window.Lampa;
L.Timeline = {filename:()=> 'test-profile', link:(card, season, episode)=>card && ({card:'tv_'+card.id, season, episode})};
const positions = [];
const play = (provider, season) => {
    const playlist = [1,2].map(episode=>({url:'https://'+provider+'.test/e'+episode,
        season, episode, timeline:{handler:(_, time)=>positions.push([episode,time])}}));
    L.Player.listener.external({...playlist[0], card:{id:123,media_type:'tv'},playlist});
    return window.lampyrisPlaybackItems(playlist[0].url);
};
const first = play('kinopub',1);
window.lampyrisSaveProgress(first[0].token, 18, 100);
window.lampyrisSaveProgress(first[1].token, 41, 100);
assert.deepEqual(positions, [[1,18],[2,41]]);
const second = play('torbox','1');
assert.deepEqual(first.map(i=>i.resumeID),second.map(i=>i.resumeID));
assert.notEqual(first[0].resumeID, first[1].resumeID);
window.lampyrisSaveProgress(first[0].token, 88, 100);
assert.equal(positions.length, 2);
console.log('Remote, credentials, episode identity and timeline smoke tests passed');
const torrentUrl = 'https://media.test/stream/' + encodeURIComponent('Хищник + Badlands.mkv') + '?link=abc&index=2';
L.Player.listener.external({url:torrentUrl});
assert.equal(window.lampyrisInfuseItems(torrentUrl, [], null, [torrentUrl])[torrentUrl].filename, 'Хищник + Badlands.mkv');
const direct = 'https://cdn.test/download?id=123';
L.Player.listener.external({url:direct, playlist:[{url:direct, path:'Folder/Мой фильм.mkv'}]});
assert.equal(window.lampyrisInfuseItems(direct, null, null, [direct])[direct].filename,'Мой фильм.mkv');
const release = 'Provider.Release.2160p.mkv';
L.Player.listener.external({url:direct, filename:release, card:{title:'Дюна', release_date:'2021-01-01'}});
assert.equal(window.lampyrisInfuseItems(direct, null, null, [direct])[direct].filename, 'Дюна (2021).mkv');
assert.equal(window.lampyrisPlaybackItems(direct)[0].title, 'Дюна (2021)');
L.Player.listener.external({url:direct, filename:'Show.S02E03.1080p.mkv', card:{name:'Разделение', media_type:'tv', id:1}});
assert.equal(window.lampyrisInfuseItems(direct, null, null, [direct])[direct].filename, 'Разделение S02E03.mkv');
assert.equal(window.lampyrisPlaybackItems(direct)[0].title, 'Разделение S02E03');
L.Player.listener.external({url:direct, filename:release, episode_name:'Пилот', card:{name:'Разделение', media_type:'tv', id:1}});
assert.equal(window.lampyrisInfuseItems(direct, null, null, [direct])[direct].filename, 'Разделение — Пилот.mkv');
assert.equal(window.lampyrisPlaybackItems(direct)[0].title, 'Разделение — Пилот');
L.Activity = {active: () => ({component:'provider'}), all: () => [
    {component:'full', movie:{id:438631, title:'Дюна', release_date:'2021-01-01'}}, {component:'provider'}
]};
L.Player.listener.external({url:direct, filename:release});
assert.equal(window.lampyrisInfuseItems(direct, null, null, [direct])[direct].filename, 'Дюна (2021).mkv');
assert.equal(window.lampyrisPlaybackItems(direct)[0].title, 'Дюна (2021)');
delete L.Activity;
const streamID = 'eaaaa541-922e-4ce7-bb5b-c4acff18dcdd';
const opaqueURL = 'https://cdn.test/' + streamID;
L.Player.listener.external({url:opaqueURL, title:streamID, card:{title:'Дэдпул и Росомаха', release_date:'2024-07-24'}});
assert.equal(window.lampyrisInfuseItems(opaqueURL, null, null, [opaqueURL])[opaqueURL].filename,'Дэдпул и Росомаха (2024)');
L.Player.listener.external({url:opaqueURL, title:streamID, first_title:'Название из карточки'});
assert.equal(window.lampyrisInfuseItems(opaqueURL, null, null, [opaqueURL])[opaqueURL].filename,'Название из карточки');
L.Player.listener.external({url:opaqueURL, title:streamID});
L.Player.playdata = () => ({url:opaqueURL, movie:{title:'Другой фильм', release_date:'2021-04-01'}});
assert.equal(window.lampyrisInfuseItems(opaqueURL, null, null, [opaqueURL])[opaqueURL].filename,'Другой фильм (2021)');
delete L.Player.playdata;
const episodes = [1, 2, 3].map(episode => ({episode, season:1, title:'Episode ' + episode, url:'https://media.test/' + episode}));
L.Player.listener.external({...episodes[1], card:{id:321, media_type:'tv'}, playlist:episodes});
const queue = window.lampyrisPlaybackItems(episodes[1].url);
assert.deepEqual(queue.map(item => item.selected), [false, true, false]);
assert.deepEqual(queue.map(item => item.media.episode), [1, 2, 3]);
assert.equal(new Set(queue.map(item => item.media.seriesKey)).size, 1);
console.log('Full playlist and selected episode smoke test passed');
// A torrent may already have an older hash-specific marker for the same movie.
const movie = {id: 777, title: 'Movie'};
const torrentMarker = {hash: 71, time: 600, updated: 1000};
let linkedMarker = {time: 2400, updated: 2000, duration: 3000};
L.Timeline.view = hash => hash === 0 ? linkedMarker : torrentMarker;
L.Player.listener.external({url: direct, card: movie, timeline: torrentMarker});
const resumeMovie = () => window.lampyrisPlaybackItems(direct)[0];
assert.equal(resumeMovie().resume, 2400);
assert.equal(resumeMovie().duration, 3000);
linkedMarker = {time: 300, updated: 3000};
assert.equal(resumeMovie().resume, 300);
assert.equal(resumeMovie().resumeUpdated, 3000);
linkedMarker = {time: 0, updated: 4000};
assert.equal(resumeMovie().resume, 0);
console.log('Cross-source progress, rewind and reset tests passed');
const callbackStream = 'https://media.test/stream/Release.S02E03.mkv?link=test&index=3&play';
L.Player.listener.infuse_build_url({data:{url:callbackStream, card:{name:'Разделение', media_type:'tv'},
    playlist:[{url:callbackStream, filename:'Release.S02E03.mkv', season:2, episode:3}]}});
const variant = callbackStream.replace('Release.S02E03', 'download');
const captured = window.lampyrisInfuseItems(variant, null, null, [variant]);
assert.equal(window.lampyrisPlaybackItems(variant)[0].coverTitle, 'Разделение S02E03');
assert.equal(captured[variant].filename, 'Разделение S02E03.mkv');
const changes = [];
const seen = [];
L.Timeline.view = () => ({handler: (...args) => changes.push(args)});
L.Favorite = {check: () => ({}), add: (section, card) => seen.push([section, card.id])};
L.Player.listener.external({url:direct, card:movie, timeline:{hash:71}});
const unknownLength = resumeMovie();
window.lampyrisSaveProgress(unknownLength.token, 1200, 0);
window.lampyrisSaveProgress(unknownLength.token, 1180, 0);
assert.deepEqual(changes, [[0,1200,0],[0,1180,0]]);
assert.deepEqual(seen, [['history',777]]);
const pulls = [];
L.Listener = {send: (channel, args) => pulls.push([channel,args])};
window.lampyrisRefreshLibrary();
assert.deepEqual(pulls, [['lampac',{name:'bookmark_pullFromServer'}],['lampac',{type:'timecode_pullFromServer'}]]);
const lookup = document.querySelector;
document.querySelector = selector => selector.includes('lampyris-server') ? {} : null;
let addressAction;
window.location.assign = url => { addressAction = url; };
L.Controller = {enter() { throw Error('Address selection fell through to web settings'); }};
window.lampyrisTVKey(13);
assert.equal(addressAction, 'lampa://showadvancedmenu');
document.querySelector = lookup;
(async () => {
    const file = 'Тор Рагнарёк.2017.Hybrid.UHD.Blu-Ray.Remux.2160p.mkv';
    const url = 'https://torbox.test/download';
    const poster = 'https://images.test/cover.jpg';
    L.Player.listener.external({url, filename:file, title:file, torrent_hash:'sample'});
    L.Api = {img: (path, size) => {
        assert.equal(path, '/wide.jpg');
        assert.equal(size, 'original');
        return poster;
    }, sources:{tmdb:{get(method, params, done) {
        assert.equal(method, 'search/movie');
        assert.equal(decodeURIComponent(params.query), 'Тор Рагнарёк');
        done({results:[{title:'Тор: Рагнарёк', release_date:'2017-11-02', poster_path:'/cover.jpg', backdrop_path:'/wide.jpg'}]});
    }}}};
    const [row] = await window.lampyrisMPVItems(url);
    assert.equal(row.title, 'Тор: Рагнарёк (2017)');
    assert.equal(row.coverTitle, row.title);
    assert.equal(row.artwork, poster);
    console.log('TorBox library release title and poster passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
