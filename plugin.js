(function () {
    'use strict';

    if (window.lampaNetflixHome) return;
    window.lampaNetflixHome = true;

    var KEY = 'lampa_netflix_home_items';
    var TRACKS_KEY = 'lampa_netflix_home_tracks';
    var LIMIT = 30;
    var trackVideo = null;
    var trackHandlers = [];

    function readTracks() {
        var value = Lampa.Storage.get(TRACKS_KEY, '{}');
        if (typeof value === 'string') {
            try { value = JSON.parse(value); } catch (e) { value = {}; }
        }
        return value && typeof value === 'object' ? value : {};
    }

    function trackInfo(track) {
        return {
            language: String(track.language || track.lang || '').toLowerCase(),
            label: String(track.label || track.name || '').toLowerCase()
        };
    }

    function matchesTrack(track, saved) {
        var info = trackInfo(track);
        return (saved.language && info.language === saved.language) ||
            (saved.label && info.label === saved.label);
    }

    function saveTrackChoice(kind, tracks, isSelected) {
        if (!tracks || !tracks.length) return;
        var selected = -1;
        for (var i = 0; i < tracks.length; i++) {
            if (isSelected(tracks[i])) { selected = i; break; }
        }

        var saved = readTracks();
        if (selected < 0 && kind === 'subs') {
            saved.subs = { off: true };
        } else if (selected >= 0) {
            var info = trackInfo(tracks[selected]);
            saved[kind] = {
                language: info.language,
                label: info.label,
                index: selected,
                off: false
            };
        }
        Lampa.Storage.set(TRACKS_KEY, JSON.stringify(saved));
    }

    function restoreTrackChoice(kind, tracks, enable, isSelected) {
        var saved = readTracks()[kind];
        if (!saved || !tracks || !tracks.length) return;

        if (kind === 'subs' && saved.off) {
            for (var i = 0; i < tracks.length; i++) enable(tracks[i], false);
            return;
        }

        var match = -1;
        for (var j = 0; j < tracks.length; j++) {
            if (matchesTrack(tracks[j], saved)) { match = j; break; }
        }
        if (match < 0 && saved.index < tracks.length) match = saved.index;
        if (match < 0) return;

        for (var k = 0; k < tracks.length; k++) enable(tracks[k], k === match);
        // Keep the stored preference aligned with the actual available track.
        saveTrackChoice(kind, tracks, isSelected);
    }

    function applyTrackPreferences() {
        var video = Lampa.PlayerVideo && Lampa.PlayerVideo.video && Lampa.PlayerVideo.video();
        if (!video || video === trackVideo) return;
        trackVideo = video;

        function audioTracks() {
            return video.audioTracks;
        }
        function subtitleTracks() {
            return video.textTracks;
        }
        function restore() {
            var audio = audioTracks();
            var subs = subtitleTracks();
            if (audio && audio.length) {
                restoreTrackChoice('audio', audio, function (track, on) { track.enabled = on; }, function (track) { return !!track.enabled; });
            }
            if (subs && subs.length) {
                restoreTrackChoice('subs', subs, function (track, on) { track.mode = on ? 'showing' : 'disabled'; }, function (track) { return track.mode === 'showing'; });
            }
        }
        function remember() {
            var audio = audioTracks();
            var subs = subtitleTracks();
            if (audio && audio.length) {
                saveTrackChoice('audio', audio, function (track) { return !!track.enabled; });
            }
            if (subs && subs.length) {
                saveTrackChoice('subs', subs, function (track) { return track.mode === 'showing'; });
            }
        }

        restore();
        ['loadedmetadata', 'canplay'].forEach(function (name) { video.addEventListener(name, restore); });
        ['change'].forEach(function (name) {
            if (video.audioTracks && video.audioTracks.addEventListener) video.audioTracks.addEventListener(name, remember);
            if (video.textTracks && video.textTracks.addEventListener) video.textTracks.addEventListener(name, remember);
        });
        trackHandlers.push(function () {
            ['loadedmetadata', 'canplay'].forEach(function (name) { video.removeEventListener(name, restore); });
            if (video.audioTracks && video.audioTracks.removeEventListener) video.audioTracks.removeEventListener('change', remember);
            if (video.textTracks && video.textTracks.removeEventListener) video.textTracks.removeEventListener('change', remember);
        });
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
            Lampa.PlayerVideo.listener.follow('canplay', applyTrackPreferences);
            Lampa.Player.listener.follow('destroy', function () {
                trackHandlers.forEach(function (remove) { remove(); });
                trackHandlers = [];
                trackVideo = null;
            });
        }
    }

    if (window.appready) init();
    else Lampa.Listener.follow('app', function (event) { if (event.type === 'ready') init(); });
})();
