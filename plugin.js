(function () {
    'use strict';

    if (window.lampaNetflixHome) return;
    window.lampaNetflixHome = true;

    var KEY = 'lampa_netflix_home_items';
    var TRACKS_KEY = 'lampa_netflix_home_tracks';
    var LIMIT = 30;
    var restoringTracks = false;

    function readTracks() {
        var value = Lampa.Storage.get(TRACKS_KEY, '{}');
        if (typeof value === 'string') {
            try { value = JSON.parse(value); } catch (e) { value = {}; }
        }
        return value && typeof value === 'object' ? value : {};
    }

    function trackInfo(track) {
        return {
            language: String(track.language || track.lang || '').toLowerCase().trim(),
            label: String(track.label || track.name || track.title || '').toLowerCase().replace(/\s+/g, ' ').trim()
        };
    }

    function trackScore(track, saved) {
        var info = trackInfo(track);
        var score = 0;
        if (saved.label && info.label === saved.label) score += 10;
        if (saved.language && info.language === saved.language) score += 5;
        return score;
    }

    function saveTrackChoice(kind, track, index) {
        var saved = readTracks();
        if (kind === 'subs' && Number(track.index) === -1) {
            saved.subs = { off: true };
        } else if (track) {
            var info = trackInfo(track);
            saved[kind] = {
                language: info.language,
                label: info.label,
                index: index,
                off: false
            };
        }
        Lampa.Storage.set(TRACKS_KEY, JSON.stringify(saved));
    }

    function watchTrack(kind, track, index) {
        if (!track) return;
        try {
            if (track.__lnhTrackWatch) return;
            track.__lnhTrackWatch = true;
        } catch (e) {}

        // Lampa selects its own track objects by setting `selected`; this also
        // works for HLS/DASH and TorrServer tracks that aren't browser TrackLists.
        try {
            var descriptor = Object.getOwnPropertyDescriptor(track, 'selected');
            var current = track.selected;
            if (!descriptor || descriptor.configurable) {
                Object.defineProperty(track, 'selected', {
                    configurable: true,
                    enumerable: descriptor ? descriptor.enumerable : true,
                    get: function () {
                        return descriptor && descriptor.get ? descriptor.get.call(track) : current;
                    },
                    set: function (value) {
                        if (descriptor && descriptor.set) descriptor.set.call(track, value);
                        else current = value;
                        if (!restoringTracks) {
                            if (value) saveTrackChoice(kind, track, index);
                            else if (kind === 'subs') {
                                window.setTimeout(function () {
                                    var selected = false;
                                    var list = track.__lnhList || [];
                                    for (var i = 0; i < list.length; i++) {
                                        if (list[i].selected) { selected = true; break; }
                                    }
                                    if (!selected) saveTrackChoice('subs', { index: -1 }, -1);
                                }, 0);
                            }
                        }
                    }
                });
            }
        } catch (e) {}

        try {
            if (typeof track.onSelect === 'function') {
                var original = track.onSelect;
                track.onSelect = function (selected) {
                    var result = original.apply(this, arguments);
                    if (!restoringTracks) saveTrackChoice(kind, selected || track, index);
                    return result;
                };
            }
        } catch (e) {}
    }

    function restoreTrackChoice(kind, tracks) {
        var saved = readTracks()[kind];
        if (!saved || !tracks || !tracks.length) return;
        for (var w = 0; w < tracks.length; w++) {
            try { tracks[w].__lnhList = tracks; } catch (e) {}
        }

        var match = -1;
        var bestScore = 0;
        if (!saved.off) {
            for (var i = 0; i < tracks.length; i++) {
                var score = trackScore(tracks[i], saved);
                if (score > bestScore) {
                    bestScore = score;
                    match = i;
                }
            }
            if (match < 0 && typeof saved.index === 'number' && tracks[saved.index]) match = saved.index;
        }

        restoringTracks = true;
        try {
            for (var j = 0; j < tracks.length; j++) {
                var active = j === match;
                if (kind === 'audio') {
                    if (typeof tracks[j].enabled !== 'undefined') tracks[j].enabled = active;
                } else if (typeof tracks[j].mode !== 'undefined') {
                    tracks[j].mode = active ? 'showing' : 'disabled';
                }
                tracks[j].selected = active;
            }
        } catch (e) {} finally {
            restoringTracks = false;
        }
        if (kind === 'subs' && Lampa.PlayerVideo && Lampa.PlayerVideo.subsview) {
            Lampa.PlayerVideo.subsview(!saved.off && match >= 0);
        }
    }

    function handleTracks(kind, tracks) {
        if (!tracks || !tracks.length) return;
        for (var i = 0; i < tracks.length; i++) watchTrack(kind, tracks[i], i);
        restoreTrackChoice(kind, tracks);
    }

    function readItems() {
        var value = Lampa.Storage.get(KEY, '[]');
        if (typeof value === 'string') {
            try { value = JSON.parse(value); } catch (e) { value = []; }
        }
        return Array.isArray(value) ? value : [];
    }

    function saveItem(card, time, duration, episode) {
        if (!card || !(card.id || card.title || card.name)) return;
        var items = readItems();
        var key = String(card.media_type || card.type || 'movie') + ':' + String(card.id || card.title || card.name);
        var item = {
            key: key,
            id: card.id,
            title: card.title || card.name || '',
            name: card.name || '',
            media_type: card.media_type || card.type || 'movie',
            poster_path: card.poster_path || '',
            backdrop_path: card.backdrop_path || '',
            overview: card.overview || '',
            time: Math.max(0, Number(time) || 0),
            duration: Math.max(0, Number(duration) || 0),
            episode: episode || '',
            updated: Date.now()
        };
        items = items.filter(function (old) { return old.key !== key; });
        if (!item.duration || item.time / item.duration < 0.96) items.unshift(item);
        Lampa.Storage.set(KEY, JSON.stringify(items.slice(0, LIMIT)));
    }

    function poster(item) {
        if (item.poster_path && /^https?:/.test(item.poster_path)) return item.poster_path;
        if (item.poster_path) return Lampa.Api.img(item.poster_path, 'w500');
        return '';
    }

    function open(item) {
        if (!item || !item.id) return;
        Lampa.Activity.push({
            url: '',
            title: item.title || item.name,
            component: 'full',
            id: item.id,
            method: item.media_type === 'tv' ? 'tv' : 'movie',
            card: item
        });
    }

    function render() {
        var items = readItems();
        var html = $('<div class="lnh"><div class="lnh__hero"><div class="lnh__hero-title">Продолжить просмотр</div><div class="lnh__hero-sub">Ваши фильмы и сериалы — в одном месте</div></div><div class="lnh__rows"></div></div>');
        var rows = html.find('.lnh__rows');
        var row = $('<section class="lnh__row"><h2>Продолжить просмотр</h2><div class="lnh__cards"></div></section>');
        var cards = row.find('.lnh__cards');

        items.forEach(function (item) {
            var percent = item.duration ? Math.max(0, Math.min(100, Math.round(item.time * 100 / item.duration))) : 0;
            var label = item.episode || (percent ? 'Продолжить · ' + percent + '%' : 'Продолжить');
            var card = $('<div class="lnh__card selector"><div class="lnh__poster"><img loading="lazy"><div class="lnh__progress"><i></i></div></div><div class="lnh__label"></div></div>');
            card.find('img').attr('src', poster(item));
            card.find('.lnh__label').text((item.title || item.name) + ' · ' + label);
            card.find('.lnh__progress i').css('width', percent + '%');
            card.on('hover:enter', function () { open(item); });
            cards.append(card);
        });
        if (!items.length) row.append('<div class="lnh__empty">Начните смотреть фильм или сериал — он появится здесь.</div>');
        rows.append(row);
        rows.append('<section class="lnh__row"><h2>Популярное</h2><div class="lnh__popular">Откройте раздел «Популярное» в каталоге Lampa — рекомендации продолжат учитывать вашу историю.</div></section>');
        return html;
    }

    function Home(object) {
        var html;
        this.create = function () { html = render(); return this.render(); };
        this.render = function () { return html; };
        this.start = function () { Lampa.Controller.enable('content'); };
        this.stop = function () {};
        this.destroy = function () { if (html) html.remove(); };
        this.empty = function () {};
    }

    function styles() {
        if (document.getElementById('lnh-style')) return;
        var style = document.createElement('style');
        style.id = 'lnh-style';
        style.textContent = '.lnh{padding:2.5em 4em;color:#fff}.lnh__hero{min-height:12em;padding:2em 0;display:flex;flex-direction:column;justify-content:flex-end;background:linear-gradient(90deg,rgba(0,0,0,.8),transparent)}.lnh__hero-title{font-size:2.8em;font-weight:700}.lnh__hero-sub{font-size:1.15em;opacity:.72;margin-top:.5em}.lnh__row{margin:1em 0 2em}.lnh__row h2{font-size:1.5em;margin:0 0 .8em}.lnh__cards{display:flex;gap:1em;overflow:hidden}.lnh__card{flex:0 0 10.5em;width:10.5em}.lnh__poster{height:15.5em;position:relative;background:#222;border-radius:.3em;overflow:hidden}.lnh__poster img{width:100%;height:100%;object-fit:cover}.lnh__progress{height:.3em;position:absolute;bottom:0;left:0;right:0;background:#555}.lnh__progress i{display:block;height:100%;background:#e50914}.lnh__label{font-size:.85em;line-height:1.3;margin-top:.45em;white-space:normal}.lnh__empty,.lnh__popular{opacity:.7;padding:1em 0}.lnh__card.focus,.lnh__card.selector.focus{transform:scale(1.05);outline:.2em solid #fff;outline-offset:.15em}';
        document.head.appendChild(style);
    }

    function init() {
        styles();
        Lampa.Component.add('lampa_netflix_home', Home);
        var button = $('<li class="menu__item selector"><div class="menu__text">Мой Netflix</div></li>');
        button.on('hover:enter', function () {
            Lampa.Activity.push({ url: '', title: 'Мой Netflix', component: 'lampa_netflix_home', page: 1 });
        });
        var list = $('.menu .menu__list').eq(0);
        if (list.length && !list.find('.lnh-menu').length) {
            button.addClass('lnh-menu');
            list.append(button);
        }
        // Lampa Timeline is the source of truth for the seek point; this small index
        // keeps the title and episode label available for a TV friendly continuation row.
        Lampa.Listener.follow('player', function (event) {
            var data = event && event.data;
            if (!data || !data.card) return;
            var time = data.time || data.position || (data.timeline && data.timeline.time);
            var duration = data.duration || (data.timeline && data.timeline.duration);
            if (time && duration) saveItem(data.card, time, duration, data.episode_name || data.episode || '');
        });
        if (Lampa.PlayerVideo && Lampa.PlayerVideo.listener) {
            Lampa.PlayerVideo.listener.follow('tracks', function (event) {
                handleTracks('audio', event && event.tracks);
            });
            Lampa.PlayerVideo.listener.follow('subs', function (event) {
                handleTracks('subs', event && event.subs);
            });
        }
    }

    if (window.appready) init();
    else Lampa.Listener.follow('app', function (event) { if (event.type === 'ready') init(); });
})();
