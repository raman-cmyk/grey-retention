-- POP-LIB-050: the popups kept from the owner's 100 concepts, in his layout,
-- published. `compiled` is the compiler's output for this exact source and
-- mapping (features/popups/seed.test.ts keeps them equal).
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0201', 'spin-to-win', 'Spin to win',
  'One tap spins the wheel. The most used popup game there is.',
  'Game', array['game', 'wheel', 'spin', 'welcome offer', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0201', 1, $seed$<div class="pz-one">
  <div class="pz-play">
    <a href="#pz-1"></a>
    <div class="pz-in" id="pz-1">
      <div class="pz-wheel">
        <span class="pz-slice">?</span>
        <span class="pz-slice">★</span>
        <span class="pz-slice">?</span>
        <span class="pz-slice">★</span>
        <span class="pz-slice">?</span>
        <span class="pz-slice">★</span>
        <span class="pz-slice">?</span>
        <span class="pz-slice">★</span>
      </div>
      <span class="pz-pin"></span>
      <span class="pz-hub"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
</div>$seed$, $seed$.pz-one { display: flex; justify-content: center; }
.pz-play { position: relative; width: 210px; height: 210px; max-width: 100%; cursor: pointer; }
.pz-play a { position: absolute; inset: 0; z-index: 2; }
.pz-in { position: absolute; inset: 0; }
.pz-wheel { position: absolute; inset: 0; border-radius: 50%; border: 6px solid var(--gp-accent); background: repeating-conic-gradient(from -22.5deg, var(--gp-accent) 0 45deg, color-mix(in srgb, var(--gp-accent) 18%, transparent) 45deg 90deg); transition: transform 3s cubic-bezier(.12,.75,.1,1); }
.pz-slice { position: absolute; left: 50%; top: 50%; width: 30px; height: 30px; margin: -15px; font-size: 24px; line-height: 30px; font-weight: 800; text-align: center; color: var(--gp-accent); transform: rotate(var(--r)) translateY(-70px); }
.pz-slice:nth-child(odd) { color: var(--gp-surface); }
.pz-slice:nth-child(1) { --r: 0deg; }
.pz-slice:nth-child(2) { --r: 45deg; }
.pz-slice:nth-child(3) { --r: 90deg; }
.pz-slice:nth-child(4) { --r: 135deg; }
.pz-slice:nth-child(5) { --r: 180deg; }
.pz-slice:nth-child(6) { --r: 225deg; }
.pz-slice:nth-child(7) { --r: 270deg; }
.pz-slice:nth-child(8) { --r: 315deg; }
.pz-pin { position: absolute; left: 50%; top: -9px; z-index: 2; margin-left: -13px; border: 13px solid transparent; border-top: 24px solid var(--gp-text); border-bottom: 0; }
.pz-hub { position: absolute; left: 50%; top: 50%; width: 40px; height: 40px; margin: -20px; border-radius: 50%; background: var(--gp-surface); border: 5px solid var(--gp-accent); }
.pz-in:target .pz-wheel { transform: rotate(1845deg); }
.pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: #dd1d1d; color: #ffffff; font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s; }
.pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere; }
:target > .pz-win { transform: translate(-50%, -50%) scale(1); }
.pz-in:target > .pz-win { transition-delay: 3s; }$seed$,
  $seed${"colors":[{"literal":"#dd1d1d","slot":"primary"},{"literal":"#ffffff","slot":"onPrimary"}],"texts":[{"className":"pz-value","slot":"offerValue"},{"className":"pz-off","slot":"offerSuffix"}],"nextClass":null,"layout":"split","copy":{"heading":"Spin to win","body":"Every spin wins. Give it a go","nextLabel":"Spin the wheel"},"playMs":4300}$seed$::jsonb, $seed${"html":"<div class=\"pz-one\">\n  <div class=\"pz-play\" data-gros-card=\"0\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-1\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-1\">\n      <div class=\"pz-wheel\">\n        <span class=\"pz-slice\">?</span>\n        <span class=\"pz-slice\">★</span>\n        <span class=\"pz-slice\">?</span>\n        <span class=\"pz-slice\">★</span>\n        <span class=\"pz-slice\">?</span>\n        <span class=\"pz-slice\">★</span>\n        <span class=\"pz-slice\">?</span>\n        <span class=\"pz-slice\">★</span>\n      </div>\n      <span class=\"pz-pin\"></span>\n      <span class=\"pz-hub\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n</div>","css":".gros-root .pz-one { display: flex; justify-content: center }\n.gros-root .pz-play { position: relative; width: 210px; height: 210px; max-width: 100%; cursor: pointer }\n.gros-root .pz-play a { position: absolute; inset: 0; z-index: 2 }\n.gros-root .pz-in { position: absolute; inset: 0 }\n.gros-root .pz-wheel { position: absolute; inset: 0; border-radius: 50%; border: 6px solid var(--gp-accent); background: repeating-conic-gradient(from -22.5deg, var(--gp-accent) 0 45deg, color-mix(in srgb, var(--gp-accent) 18%, transparent) 45deg 90deg); transition: transform 3s cubic-bezier(.12,.75,.1,1) }\n.gros-root .pz-slice { position: absolute; left: 50%; top: 50%; width: 30px; height: 30px; margin: -15px; font-size: 24px; line-height: 30px; font-weight: 800; text-align: center; color: var(--gp-accent); transform: rotate(var(--r)) translateY(-70px) }\n.gros-root .pz-slice:nth-child(odd) { color: var(--gp-surface) }\n.gros-root .pz-slice:nth-child(1) { --r: 0deg }\n.gros-root .pz-slice:nth-child(2) { --r: 45deg }\n.gros-root .pz-slice:nth-child(3) { --r: 90deg }\n.gros-root .pz-slice:nth-child(4) { --r: 135deg }\n.gros-root .pz-slice:nth-child(5) { --r: 180deg }\n.gros-root .pz-slice:nth-child(6) { --r: 225deg }\n.gros-root .pz-slice:nth-child(7) { --r: 270deg }\n.gros-root .pz-slice:nth-child(8) { --r: 315deg }\n.gros-root .pz-pin { position: absolute; left: 50%; top: -9px; z-index: 2; margin-left: -13px; border: 13px solid transparent; border-top: 24px solid var(--gp-text); border-bottom: 0 }\n.gros-root .pz-hub { position: absolute; left: 50%; top: 50%; width: 40px; height: 40px; margin: -20px; border-radius: 50%; background: var(--gp-surface); border: 5px solid var(--gp-accent) }\n.gros-root .pz-in.gros-on .pz-wheel { transform: rotate(1845deg) }\n.gros-root .pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: var(--gp-primary, #dd1d1d); color: var(--gp-on-primary, #ffffff); font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s }\n.gros-root .pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere }\n.gros-root .gros-on > .pz-win { transform: translate(-50%, -50%) scale(1) }\n.gros-root .pz-in.gros-on > .pz-win { transition-delay: 3s }","interaction":{"kind":"reveal","picks":1,"cards":1,"nextClass":null},"boundSlots":["offerValue","offerSuffix"],"layout":"split","copy":{"heading":"Spin to win","body":"Every spin wins. Give it a go","nextLabel":"Spin the wheel"},"playMs":4300,"detected":{"colors":[{"literal":"#dd1d1d","count":1},{"literal":"#ffffff","count":1}],"classes":["pz-hub","pz-in","pz-one","pz-pin","pz-play","pz-slice","pz-value","pz-wheel","pz-win","pz-off"]}}$seed$::jsonb, 2, $seed$[{"severity":"note","message":"Hash links became the reviewed card runtime: 1 cards, 1 picks. Links no longer change the page address."}]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0201';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0202', 'scratch-card', 'Scratch card',
  'Rub the panel with a finger to see the reward. Made for phones.',
  'Game', array['game', 'scratch', 'welcome offer', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0202', 1, $seed$<div class="pz-one">
  <div class="pz-play">
    <a href="#pz-1"></a>
    <div class="pz-in" id="pz-1">
      <span class="pz-under"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
      <span class="pz-cover"></span>
    </div>
  </div>
</div>$seed$, $seed$.pz-one { display: flex; justify-content: center; }
.pz-play { position: relative; width: 290px; height: 140px; max-width: 100%; cursor: pointer; }
.pz-play a { position: absolute; inset: 0; z-index: 2; }
.pz-in { position: absolute; inset: 0; }
.pz-play { border-radius: 14px; overflow: hidden; border: 2px dashed var(--gp-accent); }
.pz-under { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 8px 14px; background: color-mix(in srgb, var(--gp-accent) 12%, transparent); color: var(--gp-accent); font-size: 20px; font-weight: 700; line-height: 1.1; text-align: center; }
.pz-value { font-size: 42px; font-weight: 800; }
.pz-cover { position: absolute; inset: 0; background: var(--gp-accent); transition: opacity .35s; }
.gros-root.gros-scratching .pz-cover, .pz-in:target .pz-cover { opacity: 0; }$seed$,
  $seed${"colors":[],"texts":[{"className":"pz-value","slot":"offerValue"},{"className":"pz-off","slot":"offerSuffix"}],"nextClass":null,"layout":"split","copy":{"heading":"Scratch to reveal","body":"Rub the panel. What you see is yours","nextLabel":"Reveal it for me"},"play":"scratch","playMs":1500}$seed$::jsonb, $seed${"html":"<div class=\"pz-one\">\n  <div class=\"pz-play\" data-gros-card=\"0\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-1\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-1\">\n      <span class=\"pz-under\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n      <span class=\"pz-cover\"></span>\n    </div>\n  </div>\n</div>","css":".gros-root .pz-one { display: flex; justify-content: center }\n.gros-root .pz-play { position: relative; width: 290px; height: 140px; max-width: 100%; cursor: pointer }\n.gros-root .pz-play a { position: absolute; inset: 0; z-index: 2 }\n.gros-root .pz-in { position: absolute; inset: 0 }\n.gros-root .pz-play { border-radius: 14px; overflow: hidden; border: 2px dashed var(--gp-accent) }\n.gros-root .pz-under { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 8px 14px; background: color-mix(in srgb, var(--gp-accent) 12%, transparent); color: var(--gp-accent); font-size: 20px; font-weight: 700; line-height: 1.1; text-align: center }\n.gros-root .pz-value { font-size: 42px; font-weight: 800 }\n.gros-root .pz-cover { position: absolute; inset: 0; background: var(--gp-accent); transition: opacity .35s }\n.gros-root.gros-scratching .pz-cover, .gros-root .pz-in.gros-on .pz-cover { opacity: 0 }","interaction":{"kind":"reveal","picks":1,"cards":1,"nextClass":null},"boundSlots":["offerValue","offerSuffix"],"layout":"split","copy":{"heading":"Scratch to reveal","body":"Rub the panel. What you see is yours","nextLabel":"Reveal it for me"},"play":"scratch","playMs":1500,"detected":{"colors":[],"classes":["gros-root","gros-scratching","pz-cover","pz-in","pz-one","pz-play","pz-under","pz-value","pz-off"]}}$seed$::jsonb, 2, $seed$[{"severity":"note","message":"Hash links became the reviewed card runtime: 1 cards, 1 picks. Links no longer change the page address."}]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0202';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0231', 'product-finder', 'Product finder',
  'Three taps that tell you what to send first.',
  'Questions', array['questions', 'quiz', 'first-party data', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0231', 1, $seed$<div class="sp-none" aria-hidden="true"></div>$seed$, $seed$.sp-none { display: none; }$seed$,
  $seed${"colors":[],"texts":[],"nextClass":null,"layout":"split","copy":{"heading":"Find your match","body":"Three quick taps"},"questions":[{"text":"What are you shopping for?","options":["Everyday use","A treat","A gift","Not sure yet"]},{"text":"How often would you use it?","options":["Every day","Every week","Now and then"]},{"text":"What matters most to you?","options":["Quality","Price","Fast delivery","Style"]}],"look":"tiles"}$seed$::jsonb, $seed${"html":"<div class=\"sp-none\" aria-hidden=\"true\"></div>","css":".gros-root .sp-none { display: none }","interaction":{"kind":"none"},"boundSlots":[],"layout":"split","copy":{"heading":"Find your match","body":"Three quick taps"},"look":"tiles","questions":[{"text":"What are you shopping for?","options":["Everyday use","A treat","A gift","Not sure yet"]},{"text":"How often would you use it?","options":["Every day","Every week","Now and then"]},{"text":"What matters most to you?","options":["Quality","Price","Fast delivery","Style"]}],"detected":{"colors":[],"classes":["sp-none"]}}$seed$::jsonb, 2, $seed$[]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0231';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0251', 'mystery-offer', 'Mystery offer',
  'The offer stays a surprise until the email is in.',
  'Sign-up', array['mystery', 'welcome offer', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0251', 1, $seed$<div class="pz-secret"><span class="pz-q">?</span><span class="pz-q">?</span><span class="pz-q">?</span></div><span class="pz-none"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>$seed$, $seed$.pz-secret { display: flex; align-items: center; justify-content: center; gap: 10px; }
.pz-q { width: 74px; height: 92px; border-radius: 14px; background: var(--gp-accent); color: var(--gp-surface); font-size: 52px; font-weight: 800; line-height: 92px; text-align: center; animation: pz-nod 2.6s ease-in-out infinite; }
.pz-q:nth-child(2) { animation-delay: -.9s; }
.pz-q:nth-child(3) { animation-delay: -1.8s; }
.pz-none { display: none; }
@keyframes pz-nod { 50% { transform: translateY(-6px); } }$seed$,
  $seed${"colors":[],"texts":[{"className":"pz-value","slot":"offerValue"},{"className":"pz-off","slot":"offerSuffix"}],"nextClass":null,"layout":"split","copy":{"heading":"Your mystery offer","body":"Nobody knows it yet. Your email opens it","nextLabel":"Reveal mine"},"mystery":true}$seed$::jsonb, $seed${"html":"<div class=\"pz-secret\"><span class=\"pz-q\">?</span><span class=\"pz-q\">?</span><span class=\"pz-q\">?</span></div><span class=\"pz-none\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>","css":".gros-root .pz-secret { display: flex; align-items: center; justify-content: center; gap: 10px }\n.gros-root .pz-q { width: 74px; height: 92px; border-radius: 14px; background: var(--gp-accent); color: var(--gp-surface); font-size: 52px; font-weight: 800; line-height: 92px; text-align: center; animation: pz-nod 2.6s ease-in-out infinite }\n.gros-root .pz-q:nth-child(2) { animation-delay: -.9s }\n.gros-root .pz-q:nth-child(3) { animation-delay: -1.8s }\n.gros-root .pz-none { display: none }\n@keyframes pz-nod { 50% { transform: translateY(-6px) } }","interaction":{"kind":"none"},"boundSlots":["offerValue","offerSuffix"],"layout":"split","copy":{"heading":"Your mystery offer","body":"Nobody knows it yet. Your email opens it","nextLabel":"Reveal mine"},"mystery":true,"detected":{"colors":[],"classes":["pz-none","pz-q","pz-secret","pz-value","pz-off"]}}$seed$::jsonb, 2, $seed$[]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0251';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0211', 'pick-a-gift', 'Pick a gift',
  'Three boxes, one tap. Works all year and best around holidays.',
  'Game', array['game', 'pick one', 'welcome offer', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0211', 1, $seed$<div class="pz-set">
  <div class="pz-card">
    <a href="#pz-1"></a>
    <div class="pz-in" id="pz-1">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-2"></a>
    <div class="pz-in" id="pz-2">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-3"></a>
    <div class="pz-in" id="pz-3">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
</div>$seed$, $seed$.pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px; }
.pz-card { position: relative; flex: none; }
.pz-card a { position: absolute; inset: 0; z-index: 2; }
.pz-in { position: absolute; inset: 0; transition: opacity .3s; }
.pz-in:target { z-index: 4; }
.pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s; }
.pz-card:hover .pz-art { transform: translateY(-5px); }
.gros-root.gros-revealed .pz-in:not(:target) { opacity: .3; }
.pz-card { width: 96px; height: 104px; }
.pz-art { --pz-a: url(data:image/webp;base64,UklGRt4CAABXRUJQVlA4TNECAAAvv8AvEJAkSXLYRvn/bwtoDGDN3HYVgaS21WDwdCACPWgxTZQfhR4rQIQlQE38CSC/HgoHAJTkf4FLBQCOaI2Bh1sD/C0BBrcesLaUxVyLd4TG3KqeqMZzzd5gGs81bYi6WOnJF6SHlS7tR2Mx0FsUsFi3I7FcsztMY7lshnp16LIbzMV6j/bi4E2X1TEXbzq9uFdQ0zKNV91WOF6GKsDLvBPnFsoaibedTnRmFGeMKxNZXsFtZBRnjCuTQScmsQ5ZU+UHqCtcDK1D1lT5ienEC6wkofQDdM4cDK0kofQDrxM/cEisEo+dMC9xSKwCvxGGe0NyagKEE8DQkJyaHbI+iN2pA6ISn2fcT9QBUTtLGjU7fiIShExjyk/EznSid+yERT5PuB+xE7bTnagnEBLAJ1QnfMdPRGbZjtmMn4gd74S4G3WiMlQ7hbk6URuXtCo3hmbUHJidOTA0o2YjeyHuClWm8FSsBJ6qTOHaJc0Ku/JlIv0jWMGRLxPpr6zohjgr9BVdUeXjsbfyjtBXdEWVj2uH9AsrRKMEY0IZrBQfAiuNEowJZXALpGPYXIUPKDkG0jM84H6YB4B07dhryAhheN0q0rcw1yQh8poRpHMK9hIQApcsUNI81/4VlxD3iq85GSAHe8Gn1L/ga06GyMGUoRBYboCTSQrwipQq8kCQeQrl2gKAAusqQaZKhQOuzVw3sy44gpLxcuEAaNcYz7OeZz3PGFcDOIKTBqnUxuJYrdGSXpIGx2vkDQo4YrgAOGQok/htSfhtUBZRMydDayTOCWWNnpSuMZMyNXZStgYnhb8p2UnZGjMpU6MnpWvkpGQNNXMytIbIOUlSDVMC8s9z/JYJfsuf/37++/nvKTsV+46ZinlHT0W/o6bivMP9mfj8HQIzAfIwtxOx7CUi/Xn4kryt/Gn4irwu7SysJO8z8Ofga0b+JFfa2P6s0Q4n/zMKAA==); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat; }
@keyframes pz-shake { 20% { transform: rotate(-11deg); } 40% { transform: rotate(10deg); } 60% { transform: rotate(-8deg); } 80% { transform: rotate(5deg); } }
.pz-in:target .pz-art { animation: pz-shake .5s; opacity: .25; transition-delay: .45s; }
.pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: #dd1d1d; color: #ffffff; font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s; }
.pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere; }
:target > .pz-win { transform: translate(-50%, -50%) scale(1); }$seed$,
  $seed${"colors":[{"literal":"#dd1d1d","slot":"primary"},{"literal":"#ffffff","slot":"onPrimary"}],"texts":[{"className":"pz-value","slot":"offerValue"},{"className":"pz-off","slot":"offerSuffix"}],"nextClass":null,"layout":"split","copy":{"heading":"Pick a gift","body":"There is something in every box","nextLabel":"Open one for me"},"playMs":1600}$seed$::jsonb, $seed${"html":"<div class=\"pz-set\">\n  <div class=\"pz-card\" data-gros-card=\"0\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-1\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-1\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"1\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-2\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-2\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"2\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-3\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n</div>","css":".gros-root .pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px }\n.gros-root .pz-card { position: relative; flex: none }\n.gros-root .pz-card a { position: absolute; inset: 0; z-index: 2 }\n.gros-root .pz-in { position: absolute; inset: 0; transition: opacity .3s }\n.gros-root .pz-in.gros-on { z-index: 4 }\n.gros-root .pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s }\n.gros-root .pz-card:hover .pz-art { transform: translateY(-5px) }\n.gros-root.gros-revealed .pz-in:not(.gros-on) { opacity: .3 }\n.gros-root .pz-card { width: 96px; height: 104px }\n.gros-root .pz-art { --pz-a: url(data:image/webp;base64,UklGRt4CAABXRUJQVlA4TNECAAAvv8AvEJAkSXLYRvn/bwtoDGDN3HYVgaS21WDwdCACPWgxTZQfhR4rQIQlQE38CSC/HgoHAJTkf4FLBQCOaI2Bh1sD/C0BBrcesLaUxVyLd4TG3KqeqMZzzd5gGs81bYi6WOnJF6SHlS7tR2Mx0FsUsFi3I7FcsztMY7lshnp16LIbzMV6j/bi4E2X1TEXbzq9uFdQ0zKNV91WOF6GKsDLvBPnFsoaibedTnRmFGeMKxNZXsFtZBRnjCuTQScmsQ5ZU+UHqCtcDK1D1lT5ienEC6wkofQDdM4cDK0kofQDrxM/cEisEo+dMC9xSKwCvxGGe0NyagKEE8DQkJyaHbI+iN2pA6ISn2fcT9QBUTtLGjU7fiIShExjyk/EznSid+yERT5PuB+xE7bTnagnEBLAJ1QnfMdPRGbZjtmMn4gd74S4G3WiMlQ7hbk6URuXtCo3hmbUHJidOTA0o2YjeyHuClWm8FSsBJ6qTOHaJc0Ku/JlIv0jWMGRLxPpr6zohjgr9BVdUeXjsbfyjtBXdEWVj2uH9AsrRKMEY0IZrBQfAiuNEowJZXALpGPYXIUPKDkG0jM84H6YB4B07dhryAhheN0q0rcw1yQh8poRpHMK9hIQApcsUNI81/4VlxD3iq85GSAHe8Gn1L/ga06GyMGUoRBYboCTSQrwipQq8kCQeQrl2gKAAusqQaZKhQOuzVw3sy44gpLxcuEAaNcYz7OeZz3PGFcDOIKTBqnUxuJYrdGSXpIGx2vkDQo4YrgAOGQok/htSfhtUBZRMydDayTOCWWNnpSuMZMyNXZStgYnhb8p2UnZGjMpU6MnpWvkpGQNNXMytIbIOUlSDVMC8s9z/JYJfsuf/37++/nvKTsV+46ZinlHT0W/o6bivMP9mfj8HQIzAfIwtxOx7CUi/Xn4kryt/Gn4irwu7SysJO8z8Ofga0b+JFfa2P6s0Q4n/zMKAA==); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat }\n@keyframes pz-shake { 20% { transform: rotate(-11deg) } 40% { transform: rotate(10deg) } 60% { transform: rotate(-8deg) } 80% { transform: rotate(5deg) } }\n.gros-root .pz-in.gros-on .pz-art { animation: pz-shake .5s; opacity: .25; transition-delay: .45s }\n.gros-root .pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: var(--gp-primary, #dd1d1d); color: var(--gp-on-primary, #ffffff); font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s }\n.gros-root .pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere }\n.gros-root .gros-on > .pz-win { transform: translate(-50%, -50%) scale(1) }","interaction":{"kind":"reveal","picks":1,"cards":3,"nextClass":null},"boundSlots":["offerValue","offerSuffix"],"layout":"split","copy":{"heading":"Pick a gift","body":"There is something in every box","nextLabel":"Open one for me"},"playMs":1600,"detected":{"colors":[{"literal":"#dd1d1d","count":1},{"literal":"#ffffff","count":1}],"classes":["gros-revealed","gros-root","pz-art","pz-card","pz-in","pz-set","pz-value","pz-win","pz-off"]}}$seed$::jsonb, 2, $seed$[{"severity":"note","message":"Hash links became the reviewed card runtime: 3 cards, 1 picks. Links no longer change the page address."}]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0211';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0203', 'slot-machine', 'Slot machine',
  'Three reels, one tap, three stars. A fresh change from the wheel.',
  'Game', array['game', 'slot', 'welcome offer', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0203', 1, $seed$<div class="pz-one">
  <div class="pz-play">
    <a href="#pz-1"></a>
    <div class="pz-in" id="pz-1">
      <div class="pz-box"><span class="pz-reel"><span class="pz-strip pz-s1"><i class="pz-sym pz-diamond"></i><i class="pz-sym pz-heart"></i><i class="pz-sym pz-star"></i><i class="pz-sym pz-diamond"></i><i class="pz-sym pz-heart"></i><i class="pz-sym pz-star"></i><i class="pz-sym pz-diamond"></i><i class="pz-sym pz-heart"></i><i class="pz-sym pz-star"></i><i class="pz-sym pz-diamond"></i><i class="pz-sym pz-star"></i></span></span><span class="pz-reel"><span class="pz-strip pz-s2"><i class="pz-sym pz-heart"></i><i class="pz-sym pz-star"></i><i class="pz-sym pz-diamond"></i><i class="pz-sym pz-heart"></i><i class="pz-sym pz-star"></i><i class="pz-sym pz-diamond"></i><i class="pz-sym pz-heart"></i><i class="pz-sym pz-star"></i><i class="pz-sym pz-diamond"></i><i class="pz-sym pz-heart"></i><i class="pz-sym pz-star"></i></span></span><span class="pz-reel"><span class="pz-strip pz-s3"><i class="pz-sym pz-star"></i><i class="pz-sym pz-diamond"></i><i class="pz-sym pz-heart"></i><i class="pz-sym pz-star"></i><i class="pz-sym pz-diamond"></i><i class="pz-sym pz-heart"></i><i class="pz-sym pz-star"></i><i class="pz-sym pz-diamond"></i><i class="pz-sym pz-heart"></i><i class="pz-sym pz-star"></i><i class="pz-sym pz-star"></i></span></span></div>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
</div>$seed$, $seed$.pz-one { display: flex; justify-content: center; }
.pz-play { position: relative; width: 280px; height: 120px; max-width: 100%; cursor: pointer; }
.pz-play a { position: absolute; inset: 0; z-index: 2; }
.pz-in { position: absolute; inset: 0; }
.pz-box { position: absolute; inset: 0; display: flex; gap: 10px; padding: 14px; border-radius: 18px; background: var(--gp-accent); }
.pz-reel { position: relative; flex: 1; overflow: hidden; border-radius: 10px; background: var(--gp-surface); }
.pz-strip { position: absolute; left: 0; right: 0; top: 0; transition: transform 1.5s cubic-bezier(.2,.8,.2,1); }
.pz-s2 { transition-duration: 2.1s; }
.pz-s3 { transition-duration: 2.7s; }
.pz-sym { display: block; height: 60px; margin: 16px 12px; }
.pz-star { --pz-a: url(data:image/webp;base64,UklGRswDAABXRUJQVlA4TL8DAAAvv8AvEJDktpEgSfz/t6e7OivS4dMuEIGYthXNbhRCCCGGKIYhj08QRgqfI4e2bQYSJMltm4UjPB5lHgGCVXo7/zY0jsYgLx7wPxr0/tn/arV/xO9g6VD/obHOkU+BynHNU4zbOJ7/2Lza9APcmq4Oy1+B0vQzXJmuDuPvYGO6OixPAoXp33BdujqMZ8G2dHVYngbK0mdwVbo6jOfBpnR1WL4JFKXP4Zp0dRjfBVvS1WH5NlCSfgdXpKvD+D7YkK4Oy4lAQfo9XI+uDuNMsB1dHZZTgXL0DFyNrg7jXLAZXR2Wk4Fi9Bxci64O42ywFV0dltOBUvQsXImuDuN8sBFdHZY3AoXoebgOXR3GO8E2dF3YJZRxTwiQSulb0UpJEMLjjBJ3xf30cUcBSIVaWz+vWa1RSYC/+5FRsu9+yr8fZ5+HqI316zRrNL54nnO0ft1mH89nAL90g4fzA2q3rx+xd/AzpndM//T/pT9SX/Q0brCNY5/HLUwXNvza6yd1ZUh+7zfKrpFP45TKCiucs8Z0Y8dPRV/HgaKt40zR1HGs6Ol4oWjpeKXo6Hir6OcYULRzjCi6OYYUzRxzilaOUUUnx7CikWNc0cdxQ9HFcUnRxHFN0cNxUdHCcVfRwHFdsd8RoNjuiFDsdqQo9jqCFFsdUYqdjjDFRkeeYtvxhMoKnb6ah+AmR6xijyNZsaPaZCtMcLXZ0mJletEywdhGt0TkRlRZZdpsJaqb/G9uehYsM+Fl1rjXWgsfveul91iDpWus1aUqO6rMKR53TgZZYq0uhfi1dEuszaXEj2/x41YvP94Ka7h0hbW5lPkLGltgrS5dMXWM+dYF0nhrdemSiXuZmVVnuJh0a3Wp2BIRbm0uJWsO3do86b7zG3m0tbpUXxnGcaZ7DP7orcNoLtgW02fi3iFYihekFawW3IfRlrDj0gaHG/DruXep07rrrUYc7DKbYel2qzqqfETNDv52W83xyIHr1VJ6ofeoU05K91o1f7tuZq9UZSz8mKyiKnDCLGfREMWd02d8qlIOPQTCbpTCZKVM6YR1ViOGJ4DMNimZ2FiP3xC1bPrMe18pr7yS9arpM3W191oVVWHWkUp5p3ONlF1cqni1irIoa/AyV4o7pHirUt6uophkfV0pYztJutWIoNtl0qXyxsZ6voqGT5+ZN5Uyu9PkWOd7b1XRYKlIqpTTY0IRYx3eWF+uoqFSs+jEDIqZfzCTvRFVNDF4UimzOwN/4e831nmb8LyxN8xsrBOrKMS9/4mF77fiv7jmAAA=); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat; }
.pz-diamond { --pz-a: url(data:image/webp;base64,UklGRr4FAABXRUJQVlA4TLEFAAAvv8AvEKAkSW4kSbL/P7ulgwmYAzjNEoEmktR8hwVEYAMjSEgVCTHwQvCBCSxQZwZIkCS3bQ7OYQ2CFGaxJOU/OL/973/986Y4rNxoCGm7p8TwwvlyQQQABMrFx0cXxshjQP3dW0ruLIMNLpS2dyH2GW37YKHRsYWQrFy8b4d5dn9JZGpBXQF5DLguAG9QZ58TAM5eII7zozsPsrr4fnWWQX/OONvFUTp96BEsq4svV2fJ73h/tz/QcWSaeuxrEH4HkGF18dXqLOf1J/Fc34nF6iz1AM4TPxTri49S1w3LG/g88LAvvvhK9V8j9XMUA+Ir1d9HauEoDohvVH/OFKVZZKE4J7itKFOZxdmA+AT1HHLIEkVpNiAeVw/uKaLcmYD4DvXaLi4fDAnxsHrQsDQejAnxqHrQsHQmw4R4VD1oWFowSogH1YOGpWkGEuIx9aRhaY5pRDyknjQs7WM6Ih5RTxoWYU6JiM9Ut+dmBs1uVEA9aVgUpkbEdfWkYZG6FhGX1aOGRTo0MuKqetSwaA/NjLioHjUs3tQYEtfUs4ZFRFNGXFOPGhbVGmTEY+rmaKgjHBJX1LOGRT7CQ+KCetaw6DNMSLytHjYs+gyfEk+pOzQMEDYknlJX3EikoyFxTz29GyX7MkocY3ihhn6H3ezqd8PR1JYyWFUdnNn+iNfUD62aOGRvLRaeX7xCZ679pMR86tKikOIvcjMN//Ta7i36metDm1r2XigdxSYiG2YGiYKTwWaZdv53CEKDPc264/ykaSci1gmft3Qikj4UVcecjyZ9NgcUWzSU/iYBiZQhE61PTD3wgOvnBD8njdQptysws7DYQVYBTo2fgaXwp8e0/zkdeEXV2DKxG/0DJR9cdvGTeBj5D9R4cCzgJ3Ac6hNlOrjv4yeCER1Uk0+ccEObhOtGQS6ufd4t5R1lozb85D8ZsrGyZxx+8QVCZbyj6xmzvDTxY08FTkU8I42Ov3CBTuT2tH3t1PgXTJwvuQHoM3j+ortZo4H5ZOAnrx0kJqKfDkCfM+CiU3c28GaY3ELJx4+Pfg/6uYVSAD8++rXAJgacEH5kN6JB37xyfMCLjX4L+quu3McY241LDn/XjQc4X14NSYHNshs/CHk1OmiFywFzGm9OGoC52zHrvi03vpniGcmh9805O9UIbDLAyfPTjG9mBDYUOvDGS9M7TghsaHTsja8SVAYENgw29sZjC+p9z7j2uQ8I0Tu2A5u9zz3B9eKbtGfkgrkNat4x7BkhmNzI7KLO8owkMroQylpUN6Ev83IgfqRQoxeNyE/6MRo/vbHJBTYMBsCCFwf9rcBGTsiG8lOJbzqBjZyQTeWngv4Q9DlgS4MK+iOBDQ/saaQR3ySgT4JFhVAC+uvQF4EzHj+CNy97+h5wlr3010blwEYDzgr8tNem1TWt9roEP91swM0U+DjY2Ih2fKN6Rg7Y2Xjd+MYMbHhga4PN+EYMbEiwthCy6R1LgY0EnIX8LCOmFNgoCdlG/NQRX/GMCi9X4qdhsQqBjQGcnfhpWNyCZxSAsxM/He9oeEYCXNC4whKv4Rm54IYGG0vsNvQhuKKR9YijG4aQyBmFUOX45ldg0+blcvyU0f8jsOkCZz1+qvHNO7CpAOeYlyL639BvJ2QH8LOI/mdg003ILuBnMb4pQ58DLmqwhv4q9HngpkbW4ptaYEOCowqhSiulR2DTAc4p+KmsVL+r2F/AOeylkBR8U4QGcM7CD/2rQ3T99TD8/BgfrL5Qugg/RbRwQsBZnqZR76LqwLmMn38D5xvYRICzP017WiuiDJzj+Ek+HUExITsPPwzyGEimxssD8YM/JvMacC7ED3zMJCXgnIgf+g19AlzbuC/0Y5WE7Er8cB9DCMHFjfw8nRtCFxKyM/Hz/b9R1M/XS/FDQ0gXgHMqfr7AOfyllpAdy08+Aa5uj9zgfy4aAAA=); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat; }
.pz-heart { --pz-a: url(data:image/webp;base64,UklGRpwDAABXRUJQVlA4TJADAAAvv8AvEJDYRpIjSfTf7d27m1J5rz8CUW0b+gtrEYSQQwchdJFFCBU0mP2sHBMA//3/R2XChFTGs845z2gpONmCciG18Zxz1jNKCoY3wkwa96CnBJlGhPLcg0YyvApi0nfPG0HmEGHc875kaAvEjSu2iqEJiCnrig1HGyDuuY5GoG5IGNfR42gcM66r4agT4sZ11WwWltY11rQP1a6xlXgQNa63lbgHltb1NnQM9117j3Vgnmvv8yHCTbQSVSFh3UQ5QrqhmtQQ7YbKAdKN9WgFNW6sbCfcYJ89x303WDRjdpKz/Clu3WTLWhHPzbbiGWHdbJ82QtqNF08IN16jPsLNt/xr3M5zog31F3CWfYVZt6BPuyi3ok8/R323omrC3JIe+QwxbknWQ2/hNPoIabelbsHcnvIj6fZkHdQijr9jblHVgNhNPPJCvE0sqRNuVfWi3KqiTu/iOAB3u+oy4pb1CPGWcaSKb+OUctvyKrnOwrLK5GOKiAuY1PCEeI1ISNSohFSNTkjXeAmZGpuQLcEuYlxBMiK/suCMcAXYhHwo9RLyanRCukYlpGpkQrKGJ8RraEK0Btt8LK4BnY+GYpmPrGL5sCrsp+PjKlDpKCgX6Yg6YrOxpA50NgoaimxEB+wn4+MOIJOR0JImQ3uAzkVDU54L74JMKgZ1AZGKgLbIZOLhPsAz4dAYmUQM6gQ8EQ69dR4amlObhqXdQKYhoT3xsvBIPxBZcBiIdBIaTQDq5+BTmClyEDAU6RQ0mgLEz8CnMFdkIGCySkDBaGzuM3gWUHudZTBdXCdgvrpNwYLYXGbwBkD9u3wKOzJ7leWwpbhKwJ7yJgWLYn2RxpsAMfcYArtS7xqPwrbUv8WnsC+zl1gOG4tLBOws7hCwtbxCwt7yBokWQ+oChWBzpPZTCHZHajuFYHukdlMI9sdqM4XhQqT2UhhuRHIrheBKJHeSCA6VG0kEp4p9JFwrtpFwr7CbWAEXc7uH5XAz97fwOVzNvB18BndTs4GhcDnR8zSB27GapjBcj+QsiSBAYedYARlyf4rlkCLzZvgMcqRmgqGQJFb9NIEskewmMcTJ/U5WQKLU6+MxyJToLppAqlj1UBiCFbbOSgTRMq/KZ5AuMTWGQr5YVSgMEQv7lJUIQmbeMx6DnLF6QhFIGgn7FSsRhM28z3kM8ib6M5pA4kh+JBGEzrwXn0PuRDtnKCSPpcTwn+s=); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat; }
.pz-in:target .pz-strip { transform: translateY(-760px); }
.pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: #dd1d1d; color: #ffffff; font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s; }
.pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere; }
:target > .pz-win { transform: translate(-50%, -50%) scale(1); }
.pz-in:target > .pz-win { transition-delay: 2.8s; }$seed$,
  $seed${"colors":[{"literal":"#dd1d1d","slot":"primary"},{"literal":"#ffffff","slot":"onPrimary"}],"texts":[{"className":"pz-value","slot":"offerValue"},{"className":"pz-off","slot":"offerSuffix"}],"nextClass":null,"layout":"split","copy":{"heading":"Hit the jackpot","body":"Three stars and the offer is yours","nextLabel":"Pull the lever"},"playMs":4100}$seed$::jsonb, $seed${"html":"<div class=\"pz-one\">\n  <div class=\"pz-play\" data-gros-card=\"0\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-1\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-1\">\n      <div class=\"pz-box\"><span class=\"pz-reel\"><span class=\"pz-strip pz-s1\"><i class=\"pz-sym pz-diamond\"></i><i class=\"pz-sym pz-heart\"></i><i class=\"pz-sym pz-star\"></i><i class=\"pz-sym pz-diamond\"></i><i class=\"pz-sym pz-heart\"></i><i class=\"pz-sym pz-star\"></i><i class=\"pz-sym pz-diamond\"></i><i class=\"pz-sym pz-heart\"></i><i class=\"pz-sym pz-star\"></i><i class=\"pz-sym pz-diamond\"></i><i class=\"pz-sym pz-star\"></i></span></span><span class=\"pz-reel\"><span class=\"pz-strip pz-s2\"><i class=\"pz-sym pz-heart\"></i><i class=\"pz-sym pz-star\"></i><i class=\"pz-sym pz-diamond\"></i><i class=\"pz-sym pz-heart\"></i><i class=\"pz-sym pz-star\"></i><i class=\"pz-sym pz-diamond\"></i><i class=\"pz-sym pz-heart\"></i><i class=\"pz-sym pz-star\"></i><i class=\"pz-sym pz-diamond\"></i><i class=\"pz-sym pz-heart\"></i><i class=\"pz-sym pz-star\"></i></span></span><span class=\"pz-reel\"><span class=\"pz-strip pz-s3\"><i class=\"pz-sym pz-star\"></i><i class=\"pz-sym pz-diamond\"></i><i class=\"pz-sym pz-heart\"></i><i class=\"pz-sym pz-star\"></i><i class=\"pz-sym pz-diamond\"></i><i class=\"pz-sym pz-heart\"></i><i class=\"pz-sym pz-star\"></i><i class=\"pz-sym pz-diamond\"></i><i class=\"pz-sym pz-heart\"></i><i class=\"pz-sym pz-star\"></i><i class=\"pz-sym pz-star\"></i></span></span></div>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n</div>","css":".gros-root .pz-one { display: flex; justify-content: center }\n.gros-root .pz-play { position: relative; width: 280px; height: 120px; max-width: 100%; cursor: pointer }\n.gros-root .pz-play a { position: absolute; inset: 0; z-index: 2 }\n.gros-root .pz-in { position: absolute; inset: 0 }\n.gros-root .pz-box { position: absolute; inset: 0; display: flex; gap: 10px; padding: 14px; border-radius: 18px; background: var(--gp-accent) }\n.gros-root .pz-reel { position: relative; flex: 1; overflow: hidden; border-radius: 10px; background: var(--gp-surface) }\n.gros-root .pz-strip { position: absolute; left: 0; right: 0; top: 0; transition: transform 1.5s cubic-bezier(.2,.8,.2,1) }\n.gros-root .pz-s2 { transition-duration: 2.1s }\n.gros-root .pz-s3 { transition-duration: 2.7s }\n.gros-root .pz-sym { display: block; height: 60px; margin: 16px 12px }\n.gros-root .pz-star { --pz-a: url(data:image/webp;base64,UklGRswDAABXRUJQVlA4TL8DAAAvv8AvEJDktpEgSfz/t6e7OivS4dMuEIGYthXNbhRCCCGGKIYhj08QRgqfI4e2bQYSJMltm4UjPB5lHgGCVXo7/zY0jsYgLx7wPxr0/tn/arV/xO9g6VD/obHOkU+BynHNU4zbOJ7/2Lza9APcmq4Oy1+B0vQzXJmuDuPvYGO6OixPAoXp33BdujqMZ8G2dHVYngbK0mdwVbo6jOfBpnR1WL4JFKXP4Zp0dRjfBVvS1WH5NlCSfgdXpKvD+D7YkK4Oy4lAQfo9XI+uDuNMsB1dHZZTgXL0DFyNrg7jXLAZXR2Wk4Fi9Bxci64O42ywFV0dltOBUvQsXImuDuN8sBFdHZY3AoXoebgOXR3GO8E2dF3YJZRxTwiQSulb0UpJEMLjjBJ3xf30cUcBSIVaWz+vWa1RSYC/+5FRsu9+yr8fZ5+HqI316zRrNL54nnO0ft1mH89nAL90g4fzA2q3rx+xd/AzpndM//T/pT9SX/Q0brCNY5/HLUwXNvza6yd1ZUh+7zfKrpFP45TKCiucs8Z0Y8dPRV/HgaKt40zR1HGs6Ol4oWjpeKXo6Hir6OcYULRzjCi6OYYUzRxzilaOUUUnx7CikWNc0cdxQ9HFcUnRxHFN0cNxUdHCcVfRwHFdsd8RoNjuiFDsdqQo9jqCFFsdUYqdjjDFRkeeYtvxhMoKnb6ah+AmR6xijyNZsaPaZCtMcLXZ0mJletEywdhGt0TkRlRZZdpsJaqb/G9uehYsM+Fl1rjXWgsfveul91iDpWus1aUqO6rMKR53TgZZYq0uhfi1dEuszaXEj2/x41YvP94Ka7h0hbW5lPkLGltgrS5dMXWM+dYF0nhrdemSiXuZmVVnuJh0a3Wp2BIRbm0uJWsO3do86b7zG3m0tbpUXxnGcaZ7DP7orcNoLtgW02fi3iFYihekFawW3IfRlrDj0gaHG/DruXep07rrrUYc7DKbYel2qzqqfETNDv52W83xyIHr1VJ6ofeoU05K91o1f7tuZq9UZSz8mKyiKnDCLGfREMWd02d8qlIOPQTCbpTCZKVM6YR1ViOGJ4DMNimZ2FiP3xC1bPrMe18pr7yS9arpM3W191oVVWHWkUp5p3ONlF1cqni1irIoa/AyV4o7pHirUt6uophkfV0pYztJutWIoNtl0qXyxsZ6voqGT5+ZN5Uyu9PkWOd7b1XRYKlIqpTTY0IRYx3eWF+uoqFSs+jEDIqZfzCTvRFVNDF4UimzOwN/4e831nmb8LyxN8xsrBOrKMS9/4mF77fiv7jmAAA=); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat }\n.gros-root .pz-diamond { --pz-a: url(data:image/webp;base64,UklGRr4FAABXRUJQVlA4TLEFAAAvv8AvEKAkSW4kSbL/P7ulgwmYAzjNEoEmktR8hwVEYAMjSEgVCTHwQvCBCSxQZwZIkCS3bQ7OYQ2CFGaxJOU/OL/973/986Y4rNxoCGm7p8TwwvlyQQQABMrFx0cXxshjQP3dW0ruLIMNLpS2dyH2GW37YKHRsYWQrFy8b4d5dn9JZGpBXQF5DLguAG9QZ58TAM5eII7zozsPsrr4fnWWQX/OONvFUTp96BEsq4svV2fJ73h/tz/QcWSaeuxrEH4HkGF18dXqLOf1J/Fc34nF6iz1AM4TPxTri49S1w3LG/g88LAvvvhK9V8j9XMUA+Ir1d9HauEoDohvVH/OFKVZZKE4J7itKFOZxdmA+AT1HHLIEkVpNiAeVw/uKaLcmYD4DvXaLi4fDAnxsHrQsDQejAnxqHrQsHQmw4R4VD1oWFowSogH1YOGpWkGEuIx9aRhaY5pRDyknjQs7WM6Ih5RTxoWYU6JiM9Ut+dmBs1uVEA9aVgUpkbEdfWkYZG6FhGX1aOGRTo0MuKqetSwaA/NjLioHjUs3tQYEtfUs4ZFRFNGXFOPGhbVGmTEY+rmaKgjHBJX1LOGRT7CQ+KCetaw6DNMSLytHjYs+gyfEk+pOzQMEDYknlJX3EikoyFxTz29GyX7MkocY3ihhn6H3ezqd8PR1JYyWFUdnNn+iNfUD62aOGRvLRaeX7xCZ679pMR86tKikOIvcjMN//Ta7i36metDm1r2XigdxSYiG2YGiYKTwWaZdv53CEKDPc264/ykaSci1gmft3Qikj4UVcecjyZ9NgcUWzSU/iYBiZQhE61PTD3wgOvnBD8njdQptysws7DYQVYBTo2fgaXwp8e0/zkdeEXV2DKxG/0DJR9cdvGTeBj5D9R4cCzgJ3Ac6hNlOrjv4yeCER1Uk0+ccEObhOtGQS6ufd4t5R1lozb85D8ZsrGyZxx+8QVCZbyj6xmzvDTxY08FTkU8I42Ov3CBTuT2tH3t1PgXTJwvuQHoM3j+ortZo4H5ZOAnrx0kJqKfDkCfM+CiU3c28GaY3ELJx4+Pfg/6uYVSAD8++rXAJgacEH5kN6JB37xyfMCLjX4L+quu3McY241LDn/XjQc4X14NSYHNshs/CHk1OmiFywFzGm9OGoC52zHrvi03vpniGcmh9805O9UIbDLAyfPTjG9mBDYUOvDGS9M7TghsaHTsja8SVAYENgw29sZjC+p9z7j2uQ8I0Tu2A5u9zz3B9eKbtGfkgrkNat4x7BkhmNzI7KLO8owkMroQylpUN6Ev83IgfqRQoxeNyE/6MRo/vbHJBTYMBsCCFwf9rcBGTsiG8lOJbzqBjZyQTeWngv4Q9DlgS4MK+iOBDQ/saaQR3ySgT4JFhVAC+uvQF4EzHj+CNy97+h5wlr3010blwEYDzgr8tNem1TWt9roEP91swM0U+DjY2Ih2fKN6Rg7Y2Xjd+MYMbHhga4PN+EYMbEiwthCy6R1LgY0EnIX8LCOmFNgoCdlG/NQRX/GMCi9X4qdhsQqBjQGcnfhpWNyCZxSAsxM/He9oeEYCXNC4whKv4Rm54IYGG0vsNvQhuKKR9YijG4aQyBmFUOX45ldg0+blcvyU0f8jsOkCZz1+qvHNO7CpAOeYlyL639BvJ2QH8LOI/mdg003ILuBnMb4pQ58DLmqwhv4q9HngpkbW4ptaYEOCowqhSiulR2DTAc4p+KmsVL+r2F/AOeylkBR8U4QGcM7CD/2rQ3T99TD8/BgfrL5Qugg/RbRwQsBZnqZR76LqwLmMn38D5xvYRICzP017WiuiDJzj+Ek+HUExITsPPwzyGEimxssD8YM/JvMacC7ED3zMJCXgnIgf+g19AlzbuC/0Y5WE7Er8cB9DCMHFjfw8nRtCFxKyM/Hz/b9R1M/XS/FDQ0gXgHMqfr7AOfyllpAdy08+Aa5uj9zgfy4aAAA=); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat }\n.gros-root .pz-heart { --pz-a: url(data:image/webp;base64,UklGRpwDAABXRUJQVlA4TJADAAAvv8AvEJDYRpIjSfTf7d27m1J5rz8CUW0b+gtrEYSQQwchdJFFCBU0mP2sHBMA//3/R2XChFTGs845z2gpONmCciG18Zxz1jNKCoY3wkwa96CnBJlGhPLcg0YyvApi0nfPG0HmEGHc875kaAvEjSu2iqEJiCnrig1HGyDuuY5GoG5IGNfR42gcM66r4agT4sZ11WwWltY11rQP1a6xlXgQNa63lbgHltb1NnQM9117j3Vgnmvv8yHCTbQSVSFh3UQ5QrqhmtQQ7YbKAdKN9WgFNW6sbCfcYJ89x303WDRjdpKz/Clu3WTLWhHPzbbiGWHdbJ82QtqNF08IN16jPsLNt/xr3M5zog31F3CWfYVZt6BPuyi3ok8/R323omrC3JIe+QwxbknWQ2/hNPoIabelbsHcnvIj6fZkHdQijr9jblHVgNhNPPJCvE0sqRNuVfWi3KqiTu/iOAB3u+oy4pb1CPGWcaSKb+OUctvyKrnOwrLK5GOKiAuY1PCEeI1ISNSohFSNTkjXeAmZGpuQLcEuYlxBMiK/suCMcAXYhHwo9RLyanRCukYlpGpkQrKGJ8RraEK0Btt8LK4BnY+GYpmPrGL5sCrsp+PjKlDpKCgX6Yg6YrOxpA50NgoaimxEB+wn4+MOIJOR0JImQ3uAzkVDU54L74JMKgZ1AZGKgLbIZOLhPsAz4dAYmUQM6gQ8EQ69dR4amlObhqXdQKYhoT3xsvBIPxBZcBiIdBIaTQDq5+BTmClyEDAU6RQ0mgLEz8CnMFdkIGCySkDBaGzuM3gWUHudZTBdXCdgvrpNwYLYXGbwBkD9u3wKOzJ7leWwpbhKwJ7yJgWLYn2RxpsAMfcYArtS7xqPwrbUv8WnsC+zl1gOG4tLBOws7hCwtbxCwt7yBokWQ+oChWBzpPZTCHZHajuFYHukdlMI9sdqM4XhQqT2UhhuRHIrheBKJHeSCA6VG0kEp4p9JFwrtpFwr7CbWAEXc7uH5XAz97fwOVzNvB18BndTs4GhcDnR8zSB27GapjBcj+QsiSBAYedYARlyf4rlkCLzZvgMcqRmgqGQJFb9NIEskewmMcTJ/U5WQKLU6+MxyJToLppAqlj1UBiCFbbOSgTRMq/KZ5AuMTWGQr5YVSgMEQv7lJUIQmbeMx6DnLF6QhFIGgn7FSsRhM28z3kM8ib6M5pA4kh+JBGEzrwXn0PuRDtnKCSPpcTwn+s=); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat }\n.gros-root .pz-in.gros-on .pz-strip { transform: translateY(-760px) }\n.gros-root .pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: var(--gp-primary, #dd1d1d); color: var(--gp-on-primary, #ffffff); font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s }\n.gros-root .pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere }\n.gros-root .gros-on > .pz-win { transform: translate(-50%, -50%) scale(1) }\n.gros-root .pz-in.gros-on > .pz-win { transition-delay: 2.8s }","interaction":{"kind":"reveal","picks":1,"cards":1,"nextClass":null},"boundSlots":["offerValue","offerSuffix"],"layout":"split","copy":{"heading":"Hit the jackpot","body":"Three stars and the offer is yours","nextLabel":"Pull the lever"},"playMs":4100,"detected":{"colors":[{"literal":"#dd1d1d","count":1},{"literal":"#ffffff","count":1}],"classes":["pz-box","pz-diamond","pz-heart","pz-in","pz-one","pz-play","pz-reel","pz-s2","pz-s3","pz-star","pz-strip","pz-sym","pz-value","pz-win","pz-s1","pz-off"]}}$seed$::jsonb, 2, $seed$[{"severity":"note","message":"Hash links became the reviewed card runtime: 1 cards, 1 picks. Links no longer change the page address."}]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0203';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0204', 'plinko', 'Plinko',
  'A ball bounces down through the pegs into a prize.',
  'Game', array['game', 'plinko', 'welcome offer', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0204', 1, $seed$<div class="pz-one">
  <div class="pz-play">
    <a href="#pz-1"></a>
    <div class="pz-in" id="pz-1">
      <div class="pz-board"></div>
      <span class="pz-ball"></span>
      <div class="pz-bins"><i>?</i><i>?</i><i>?</i><i>?</i><i>?</i></div>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
</div>$seed$, $seed$.pz-one { display: flex; justify-content: center; }
.pz-play { position: relative; width: 250px; height: 190px; max-width: 100%; cursor: pointer; }
.pz-play a { position: absolute; inset: 0; z-index: 2; }
.pz-in { position: absolute; inset: 0; }
.pz-board { position: absolute; inset: 0 0 36px; background: radial-gradient(circle, var(--gp-accent) 4px, transparent 5px) 0 0 / 50px 56px, radial-gradient(circle, var(--gp-accent) 4px, transparent 5px) 25px 28px / 50px 56px; }
.pz-ball { position: absolute; left: 116px; top: -4px; width: 18px; height: 18px; border-radius: 50%; background: #dd1d1d; box-shadow: 0 0 0 3px var(--gp-surface); }
.pz-bins { position: absolute; left: 0; right: 0; bottom: 0; display: flex; gap: 4px; }
.pz-bins i { flex: 1; height: 34px; border-radius: 4px 4px 10px 10px; background: color-mix(in srgb, var(--gp-accent) 16%, transparent); color: var(--gp-accent); font-style: normal; font-weight: 800; line-height: 34px; text-align: center; transition: background .2s 2.3s, color .2s 2.3s; }
@keyframes pz-drop { 0% { transform: translate(0,0); } 14% { transform: translate(2px,36px); } 20% { transform: translate(14px,28px); } 32% { transform: translate(26px,64px); } 38% { transform: translate(14px,56px); } 50% { transform: translate(0,92px); } 56% { transform: translate(14px,84px); } 68% { transform: translate(27px,120px); } 74% { transform: translate(40px,112px); } 100% { transform: translate(50px,166px); } }
.pz-in:target .pz-ball { transform: translate(50px,166px); animation: pz-drop 2.3s ease-in; }
.pz-in:target .pz-bins i:nth-child(4) { background: #dd1d1d; color: #ffffff; }
.pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: #dd1d1d; color: #ffffff; font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s; }
.pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere; }
:target > .pz-win { transform: translate(-50%, -50%) scale(1); }
.pz-in:target > .pz-win { transition-delay: 2.5s; }$seed$,
  $seed${"colors":[{"literal":"#dd1d1d","slot":"primary"},{"literal":"#ffffff","slot":"onPrimary"}],"texts":[{"className":"pz-value","slot":"offerValue"},{"className":"pz-off","slot":"offerSuffix"}],"nextClass":null,"layout":"split","copy":{"heading":"Drop the ball","body":"Wherever it lands, you win","nextLabel":"Drop it"},"playMs":3800}$seed$::jsonb, $seed${"html":"<div class=\"pz-one\">\n  <div class=\"pz-play\" data-gros-card=\"0\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-1\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-1\">\n      <div class=\"pz-board\"></div>\n      <span class=\"pz-ball\"></span>\n      <div class=\"pz-bins\"><i>?</i><i>?</i><i>?</i><i>?</i><i>?</i></div>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n</div>","css":".gros-root .pz-one { display: flex; justify-content: center }\n.gros-root .pz-play { position: relative; width: 250px; height: 190px; max-width: 100%; cursor: pointer }\n.gros-root .pz-play a { position: absolute; inset: 0; z-index: 2 }\n.gros-root .pz-in { position: absolute; inset: 0 }\n.gros-root .pz-board { position: absolute; inset: 0 0 36px; background: radial-gradient(circle, var(--gp-accent) 4px, transparent 5px) 0 0 / 50px 56px, radial-gradient(circle, var(--gp-accent) 4px, transparent 5px) 25px 28px / 50px 56px }\n.gros-root .pz-ball { position: absolute; left: 116px; top: -4px; width: 18px; height: 18px; border-radius: 50%; background: var(--gp-primary, #dd1d1d); box-shadow: 0 0 0 3px var(--gp-surface) }\n.gros-root .pz-bins { position: absolute; left: 0; right: 0; bottom: 0; display: flex; gap: 4px }\n.gros-root .pz-bins i { flex: 1; height: 34px; border-radius: 4px 4px 10px 10px; background: color-mix(in srgb, var(--gp-accent) 16%, transparent); color: var(--gp-accent); font-style: normal; font-weight: 800; line-height: 34px; text-align: center; transition: background .2s 2.3s, color .2s 2.3s }\n@keyframes pz-drop { 0% { transform: translate(0,0) } 14% { transform: translate(2px,36px) } 20% { transform: translate(14px,28px) } 32% { transform: translate(26px,64px) } 38% { transform: translate(14px,56px) } 50% { transform: translate(0,92px) } 56% { transform: translate(14px,84px) } 68% { transform: translate(27px,120px) } 74% { transform: translate(40px,112px) } 100% { transform: translate(50px,166px) } }\n.gros-root .pz-in.gros-on .pz-ball { transform: translate(50px,166px); animation: pz-drop 2.3s ease-in }\n.gros-root .pz-in.gros-on .pz-bins i:nth-child(4) { background: var(--gp-primary, #dd1d1d); color: var(--gp-on-primary, #ffffff) }\n.gros-root .pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: var(--gp-primary, #dd1d1d); color: var(--gp-on-primary, #ffffff); font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s }\n.gros-root .pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere }\n.gros-root .gros-on > .pz-win { transform: translate(-50%, -50%) scale(1) }\n.gros-root .pz-in.gros-on > .pz-win { transition-delay: 2.5s }","interaction":{"kind":"reveal","picks":1,"cards":1,"nextClass":null},"boundSlots":["offerValue","offerSuffix"],"layout":"split","copy":{"heading":"Drop the ball","body":"Wherever it lands, you win","nextLabel":"Drop it"},"playMs":3800,"detected":{"colors":[{"literal":"#dd1d1d","count":3},{"literal":"#ffffff","count":2}],"classes":["pz-ball","pz-bins","pz-board","pz-in","pz-one","pz-play","pz-value","pz-win","pz-off"]}}$seed$::jsonb, 2, $seed$[{"severity":"note","message":"Hash links became the reviewed card runtime: 1 cards, 1 picks. Links no longer change the page address."}]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0204';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0252', 'yes-or-no', 'Yes or no',
  'One easy yes before the email. Small step, big difference.',
  'Sign-up', array['welcome offer', 'micro commitment', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0252', 1, $seed$<div class="sp-none" aria-hidden="true"></div>$seed$, $seed$.sp-none { display: none; }$seed$,
  $seed${"colors":[],"texts":[],"nextClass":null,"layout":"split","copy":{"heading":"Want?","body":"Two taps. That is all it takes","nextLabel":"Yes please"}}$seed$::jsonb, $seed${"html":"<div class=\"sp-none\" aria-hidden=\"true\"></div>","css":".gros-root .sp-none { display: none }","interaction":{"kind":"none"},"boundSlots":[],"layout":"split","copy":{"heading":"Want?","body":"Two taps. That is all it takes","nextLabel":"Yes please"},"detected":{"colors":[],"classes":["sp-none"]}}$seed$::jsonb, 2, $seed$[]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0252';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0205', 'press-and-hold', 'Press and hold',
  'Hold for a moment and it unlocks. A tiny first step before the email.',
  'Game', array['game', 'hold', 'welcome offer', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0205', 1, $seed$<div class="pz-one">
  <div class="pz-play">
    <a href="#pz-1"></a>
    <div class="pz-in" id="pz-1">
      <span class="pz-ring"><i class="pz-fill"></i><i class="pz-hand"></i></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
</div>$seed$, $seed$.pz-one { display: flex; justify-content: center; }
.pz-play { position: relative; width: 160px; height: 160px; max-width: 100%; cursor: pointer; }
.pz-play a { position: absolute; inset: 0; z-index: 2; }
.pz-in { position: absolute; inset: 0; }
.pz-ring { position: absolute; inset: 0; border-radius: 50%; overflow: hidden; border: 5px solid var(--gp-accent); background: color-mix(in srgb, var(--gp-accent) 10%, transparent); }
.pz-fill { position: absolute; left: 0; right: 0; bottom: 0; height: 100%; background: color-mix(in srgb, var(--gp-accent) 55%, transparent); transform: scaleY(0); transform-origin: bottom; transition: transform .3s; }
.gros-root.gros-holding .pz-fill { transform: scaleY(1); transition: transform 1.5s linear; }
.pz-hand { position: absolute; inset: 38px; --pz-a: url(data:image/webp;base64,UklGRoYCAABXRUJQVlA4THkCAAAvv8AvEH8QEQobSUqDb7g7tECA9P9W06GP3Uq0kKpt22Ir78xS3JO7e3MnujucwXAEDNVdojZdOxEZaM6WjtO3u3xl8f/f+v43IhH9h+BGkiLJtQdxDMO7L8C/Imfl/u0TqN0cEmleTeyRVM0aWpuGqjXnWXXKb3OK9aU4hvTFD5dlnPpcKpRWiHNyjO67DSd9D/k7Otx2Mepxu0r6meSfOOBWz2jQ7SujIbdmRuKZ//4zsGrf3cfvP3/+/PHJ+e2zGV16I855eXgCm6vRWM9lNGk+GnOZArwW39TPp1IGzol/jsVEisBpzRJwNubiWgKcNyq6JWAHFeUSsIiJawlwf98CO7kX8VAvwYt4qJfgLKahX4In09AvwRUaNfwEBXob6GUROynQm2pnbCinrMx4Mfj14oQg6q2eeqt+xkkhSM7GL6leCnMhlE3vxJaTIYw08dP1S2iPK2qy3OSrDzgk2uOimuyysFtcU1Ie17n+ggqphTqnVHdcqv8Lmm262z2LkY//L6iQmd8LnPj4/4IKX83vBZaimvpYtdlCr0eq5j/WDkdKWvpzhQASLf+5juWzLvG/EIsx1eGV2vpqoU28U2Tzyi8xVW/hjJ+wWRFWBovpD6piop1eXVBXwf6OBCbTG9IpG03WAjxqaFNIG8Gey8Ge08CeI8Gew8GeZbBnAeyZA3vGIM96gDwrAHmmAHnuAnsuB3uOAnsOB3sWwJ45kGdzBPKsAOSZAOS5ESDPqWDPYWDPPNgzBnlmAHmmAHluBMhzFNizDPbMgTy/RiDPewB57gLIcxlAnsPBngWwZwzyzADyTAHy3AiQ5zSw53CwZwHsGeMPpQEA); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat; }
.pz-in:target .pz-fill { transform: scaleY(1); }
.pz-in:target .pz-hand { opacity: 0; }
.pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: #dd1d1d; color: #ffffff; font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s; }
.pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere; }
:target > .pz-win { transform: translate(-50%, -50%) scale(1); }$seed$,
  $seed${"colors":[{"literal":"#dd1d1d","slot":"primary"},{"literal":"#ffffff","slot":"onPrimary"}],"texts":[{"className":"pz-value","slot":"offerValue"},{"className":"pz-off","slot":"offerSuffix"}],"nextClass":null,"layout":"split","copy":{"heading":"Hold to unlock","body":"Keep your finger on the circle","nextLabel":"Unlock it for me"},"play":"hold","playMs":1500}$seed$::jsonb, $seed${"html":"<div class=\"pz-one\">\n  <div class=\"pz-play\" data-gros-card=\"0\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-1\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-1\">\n      <span class=\"pz-ring\"><i class=\"pz-fill\"></i><i class=\"pz-hand\"></i></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n</div>","css":".gros-root .pz-one { display: flex; justify-content: center }\n.gros-root .pz-play { position: relative; width: 160px; height: 160px; max-width: 100%; cursor: pointer }\n.gros-root .pz-play a { position: absolute; inset: 0; z-index: 2 }\n.gros-root .pz-in { position: absolute; inset: 0 }\n.gros-root .pz-ring { position: absolute; inset: 0; border-radius: 50%; overflow: hidden; border: 5px solid var(--gp-accent); background: color-mix(in srgb, var(--gp-accent) 10%, transparent) }\n.gros-root .pz-fill { position: absolute; left: 0; right: 0; bottom: 0; height: 100%; background: color-mix(in srgb, var(--gp-accent) 55%, transparent); transform: scaleY(0); transform-origin: bottom; transition: transform .3s }\n.gros-root.gros-holding .pz-fill { transform: scaleY(1); transition: transform 1.5s linear }\n.gros-root .pz-hand { position: absolute; inset: 38px; --pz-a: url(data:image/webp;base64,UklGRoYCAABXRUJQVlA4THkCAAAvv8AvEH8QEQobSUqDb7g7tECA9P9W06GP3Uq0kKpt22Ir78xS3JO7e3MnujucwXAEDNVdojZdOxEZaM6WjtO3u3xl8f/f+v43IhH9h+BGkiLJtQdxDMO7L8C/Imfl/u0TqN0cEmleTeyRVM0aWpuGqjXnWXXKb3OK9aU4hvTFD5dlnPpcKpRWiHNyjO67DSd9D/k7Otx2Mepxu0r6meSfOOBWz2jQ7SujIbdmRuKZ//4zsGrf3cfvP3/+/PHJ+e2zGV16I855eXgCm6vRWM9lNGk+GnOZArwW39TPp1IGzol/jsVEisBpzRJwNubiWgKcNyq6JWAHFeUSsIiJawlwf98CO7kX8VAvwYt4qJfgLKahX4In09AvwRUaNfwEBXob6GUROynQm2pnbCinrMx4Mfj14oQg6q2eeqt+xkkhSM7GL6leCnMhlE3vxJaTIYw08dP1S2iPK2qy3OSrDzgk2uOimuyysFtcU1Ie17n+ggqphTqnVHdcqv8Lmm262z2LkY//L6iQmd8LnPj4/4IKX83vBZaimvpYtdlCr0eq5j/WDkdKWvpzhQASLf+5juWzLvG/EIsx1eGV2vpqoU28U2Tzyi8xVW/hjJ+wWRFWBovpD6piop1eXVBXwf6OBCbTG9IpG03WAjxqaFNIG8Gey8Ge08CeI8Gew8GeZbBnAeyZA3vGIM96gDwrAHmmAHnuAnsuB3uOAnsOB3sWwJ45kGdzBPKsAOSZAOS5ESDPqWDPYWDPPNgzBnlmAHmmAHluBMhzFNizDPbMgTy/RiDPewB57gLIcxlAnsPBngWwZwzyzADyTAHy3AiQ5zSw53CwZwHsGeMPpQEA); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat }\n.gros-root .pz-in.gros-on .pz-fill { transform: scaleY(1) }\n.gros-root .pz-in.gros-on .pz-hand { opacity: 0 }\n.gros-root .pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: var(--gp-primary, #dd1d1d); color: var(--gp-on-primary, #ffffff); font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s }\n.gros-root .pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere }\n.gros-root .gros-on > .pz-win { transform: translate(-50%, -50%) scale(1) }","interaction":{"kind":"reveal","picks":1,"cards":1,"nextClass":null},"boundSlots":["offerValue","offerSuffix"],"layout":"split","copy":{"heading":"Hold to unlock","body":"Keep your finger on the circle","nextLabel":"Unlock it for me"},"play":"hold","playMs":1500,"detected":{"colors":[{"literal":"#dd1d1d","count":1},{"literal":"#ffffff","count":1}],"classes":["gros-holding","gros-root","pz-fill","pz-hand","pz-in","pz-one","pz-play","pz-ring","pz-value","pz-win","pz-off"]}}$seed$::jsonb, 2, $seed$[{"severity":"note","message":"Hash links became the reviewed card runtime: 1 cards, 1 picks. Links no longer change the page address."}]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0205';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0206', 'roll-the-dice', 'Roll the dice',
  'Two dice, one tap, a double six.',
  'Game', array['game', 'dice', 'welcome offer', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0206', 1, $seed$<div class="pz-one">
  <div class="pz-play">
    <a href="#pz-1"></a>
    <div class="pz-in" id="pz-1">
      <span class="pz-die pz-d1"></span><span class="pz-die pz-d2"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
</div>$seed$, $seed$.pz-one { display: flex; justify-content: center; }
.pz-play { position: relative; width: 230px; height: 120px; max-width: 100%; cursor: pointer; }
.pz-play a { position: absolute; inset: 0; z-index: 2; }
.pz-in { position: absolute; inset: 0; }
.pz-die { position: absolute; top: 10px; width: 96px; height: 96px; border-radius: 20px; background: radial-gradient(circle at 28% 28%, var(--gp-surface) 0 8px, transparent 9px), radial-gradient(circle at 50% 50%, var(--gp-surface) 0 8px, transparent 9px), radial-gradient(circle at 72% 72%, var(--gp-surface) 0 8px, transparent 9px), var(--gp-accent); }
.pz-d1 { left: 8px; transform: rotate(-9deg); }
.pz-d2 { right: 8px; background: radial-gradient(circle at 28% 28%, var(--gp-surface) 0 8px, transparent 9px), radial-gradient(circle at 72% 72%, var(--gp-surface) 0 8px, transparent 9px), var(--gp-accent); transform: rotate(8deg); }
@keyframes pz-roll { 0% { transform: translateY(0) rotate(0); } 30% { transform: translateY(-34px) rotate(200deg); } 60% { transform: translateY(0) rotate(420deg); } 78% { transform: translateY(-12px) rotate(560deg); } 100% { transform: translateY(0) rotate(720deg); } }
.pz-in:target .pz-die { background: radial-gradient(circle at 28% 24%, var(--gp-surface) 0 8px, transparent 9px), radial-gradient(circle at 28% 50%, var(--gp-surface) 0 8px, transparent 9px), radial-gradient(circle at 28% 76%, var(--gp-surface) 0 8px, transparent 9px), radial-gradient(circle at 72% 24%, var(--gp-surface) 0 8px, transparent 9px), radial-gradient(circle at 72% 50%, var(--gp-surface) 0 8px, transparent 9px), radial-gradient(circle at 72% 76%, var(--gp-surface) 0 8px, transparent 9px), var(--gp-accent); transform: none; animation: pz-roll 1.3s; }
.pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: #dd1d1d; color: #ffffff; font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s; }
.pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere; }
:target > .pz-win { transform: translate(-50%, -50%) scale(1); }
.pz-in:target > .pz-win { transition-delay: 1.4s; }$seed$,
  $seed${"colors":[{"literal":"#dd1d1d","slot":"primary"},{"literal":"#ffffff","slot":"onPrimary"}],"texts":[{"className":"pz-value","slot":"offerValue"},{"className":"pz-off","slot":"offerSuffix"}],"nextClass":null,"layout":"split","copy":{"heading":"Roll the dice","body":"Every roll wins something","nextLabel":"Roll"},"playMs":2700}$seed$::jsonb, $seed${"html":"<div class=\"pz-one\">\n  <div class=\"pz-play\" data-gros-card=\"0\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-1\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-1\">\n      <span class=\"pz-die pz-d1\"></span><span class=\"pz-die pz-d2\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n</div>","css":".gros-root .pz-one { display: flex; justify-content: center }\n.gros-root .pz-play { position: relative; width: 230px; height: 120px; max-width: 100%; cursor: pointer }\n.gros-root .pz-play a { position: absolute; inset: 0; z-index: 2 }\n.gros-root .pz-in { position: absolute; inset: 0 }\n.gros-root .pz-die { position: absolute; top: 10px; width: 96px; height: 96px; border-radius: 20px; background: radial-gradient(circle at 28% 28%, var(--gp-surface) 0 8px, transparent 9px), radial-gradient(circle at 50% 50%, var(--gp-surface) 0 8px, transparent 9px), radial-gradient(circle at 72% 72%, var(--gp-surface) 0 8px, transparent 9px), var(--gp-accent) }\n.gros-root .pz-d1 { left: 8px; transform: rotate(-9deg) }\n.gros-root .pz-d2 { right: 8px; background: radial-gradient(circle at 28% 28%, var(--gp-surface) 0 8px, transparent 9px), radial-gradient(circle at 72% 72%, var(--gp-surface) 0 8px, transparent 9px), var(--gp-accent); transform: rotate(8deg) }\n@keyframes pz-roll { 0% { transform: translateY(0) rotate(0) } 30% { transform: translateY(-34px) rotate(200deg) } 60% { transform: translateY(0) rotate(420deg) } 78% { transform: translateY(-12px) rotate(560deg) } 100% { transform: translateY(0) rotate(720deg) } }\n.gros-root .pz-in.gros-on .pz-die { background: radial-gradient(circle at 28% 24%, var(--gp-surface) 0 8px, transparent 9px), radial-gradient(circle at 28% 50%, var(--gp-surface) 0 8px, transparent 9px), radial-gradient(circle at 28% 76%, var(--gp-surface) 0 8px, transparent 9px), radial-gradient(circle at 72% 24%, var(--gp-surface) 0 8px, transparent 9px), radial-gradient(circle at 72% 50%, var(--gp-surface) 0 8px, transparent 9px), radial-gradient(circle at 72% 76%, var(--gp-surface) 0 8px, transparent 9px), var(--gp-accent); transform: none; animation: pz-roll 1.3s }\n.gros-root .pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: var(--gp-primary, #dd1d1d); color: var(--gp-on-primary, #ffffff); font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s }\n.gros-root .pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere }\n.gros-root .gros-on > .pz-win { transform: translate(-50%, -50%) scale(1) }\n.gros-root .pz-in.gros-on > .pz-win { transition-delay: 1.4s }","interaction":{"kind":"reveal","picks":1,"cards":1,"nextClass":null},"boundSlots":["offerValue","offerSuffix"],"layout":"split","copy":{"heading":"Roll the dice","body":"Every roll wins something","nextLabel":"Roll"},"playMs":2700,"detected":{"colors":[{"literal":"#dd1d1d","count":1},{"literal":"#ffffff","count":1}],"classes":["pz-d1","pz-d2","pz-die","pz-in","pz-one","pz-play","pz-value","pz-win","pz-off"]}}$seed$::jsonb, 2, $seed$[{"severity":"note","message":"Hash links became the reviewed card runtime: 1 cards, 1 picks. Links no longer change the page address."}]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0206';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0207', 'capsule-machine', 'Capsule machine',
  'Turn the handle and a capsule drops out with the reward.',
  'Game', array['game', 'mystery', 'welcome offer', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0207', 1, $seed$<div class="pz-one">
  <div class="pz-play">
    <a href="#pz-1"></a>
    <div class="pz-in" id="pz-1">
      <span class="pz-dome"></span><span class="pz-base"><i class="pz-knob"></i><i class="pz-hole"></i></span>
      <span class="pz-egg"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
</div>$seed$, $seed$.pz-one { display: flex; justify-content: center; }
.pz-play { position: relative; width: 170px; height: 200px; max-width: 100%; cursor: pointer; }
.pz-play a { position: absolute; inset: 0; z-index: 2; }
.pz-in { position: absolute; inset: 0; }
.pz-dome { position: absolute; left: 10px; right: 10px; top: 0; height: 130px; border-radius: 75px 75px 12px 12px; border: 5px solid var(--gp-accent); background: radial-gradient(circle at 24% 78%, var(--gp-accent) 0 17px, transparent 18px), radial-gradient(circle at 55% 82%, color-mix(in srgb, var(--gp-accent) 55%, transparent) 0 17px, transparent 18px), radial-gradient(circle at 82% 74%, var(--gp-accent) 0 17px, transparent 18px), radial-gradient(circle at 38% 52%, color-mix(in srgb, var(--gp-accent) 55%, transparent) 0 17px, transparent 18px), radial-gradient(circle at 68% 48%, var(--gp-accent) 0 17px, transparent 18px), color-mix(in srgb, var(--gp-accent) 10%, transparent); }
.pz-base { position: absolute; left: 0; right: 0; bottom: 0; height: 74px; border-radius: 12px; background: var(--gp-accent); }
.pz-knob { position: absolute; left: 26px; top: 16px; width: 42px; height: 42px; border-radius: 50%; background: linear-gradient(var(--gp-accent), var(--gp-accent)) center / 32px 8px no-repeat, var(--gp-surface); transition: transform .7s; }
.pz-hole { position: absolute; right: 24px; top: 22px; width: 44px; height: 40px; border-radius: 22px 22px 6px 6px; background: var(--gp-surface); }
.pz-egg { position: absolute; right: 30px; bottom: 14px; width: 32px; height: 32px; border-radius: 50%; border: 2px solid var(--gp-text); background: linear-gradient(#dd1d1d 50%, #ffffff 50%); transform: scale(0); transition: transform .4s cubic-bezier(.3,1.6,.5,1) .7s; }
.pz-in:target .pz-knob { transform: rotate(360deg); }
.pz-in:target .pz-egg { transform: scale(1); }
.pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: #dd1d1d; color: #ffffff; font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s; }
.pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere; }
:target > .pz-win { transform: translate(-50%, -50%) scale(1); }
.pz-in:target > .pz-win { transition-delay: 1.2s; }$seed$,
  $seed${"colors":[{"literal":"#dd1d1d","slot":"primary"},{"literal":"#ffffff","slot":"onPrimary"}],"texts":[{"className":"pz-value","slot":"offerValue"},{"className":"pz-off","slot":"offerSuffix"}],"nextClass":null,"layout":"split","copy":{"heading":"One turn, one prize","body":"Turn the handle and see what drops","nextLabel":"Turn the handle"},"playMs":2500}$seed$::jsonb, $seed${"html":"<div class=\"pz-one\">\n  <div class=\"pz-play\" data-gros-card=\"0\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-1\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-1\">\n      <span class=\"pz-dome\"></span><span class=\"pz-base\"><i class=\"pz-knob\"></i><i class=\"pz-hole\"></i></span>\n      <span class=\"pz-egg\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n</div>","css":".gros-root .pz-one { display: flex; justify-content: center }\n.gros-root .pz-play { position: relative; width: 170px; height: 200px; max-width: 100%; cursor: pointer }\n.gros-root .pz-play a { position: absolute; inset: 0; z-index: 2 }\n.gros-root .pz-in { position: absolute; inset: 0 }\n.gros-root .pz-dome { position: absolute; left: 10px; right: 10px; top: 0; height: 130px; border-radius: 75px 75px 12px 12px; border: 5px solid var(--gp-accent); background: radial-gradient(circle at 24% 78%, var(--gp-accent) 0 17px, transparent 18px), radial-gradient(circle at 55% 82%, color-mix(in srgb, var(--gp-accent) 55%, transparent) 0 17px, transparent 18px), radial-gradient(circle at 82% 74%, var(--gp-accent) 0 17px, transparent 18px), radial-gradient(circle at 38% 52%, color-mix(in srgb, var(--gp-accent) 55%, transparent) 0 17px, transparent 18px), radial-gradient(circle at 68% 48%, var(--gp-accent) 0 17px, transparent 18px), color-mix(in srgb, var(--gp-accent) 10%, transparent) }\n.gros-root .pz-base { position: absolute; left: 0; right: 0; bottom: 0; height: 74px; border-radius: 12px; background: var(--gp-accent) }\n.gros-root .pz-knob { position: absolute; left: 26px; top: 16px; width: 42px; height: 42px; border-radius: 50%; background: linear-gradient(var(--gp-accent), var(--gp-accent)) center / 32px 8px no-repeat, var(--gp-surface); transition: transform .7s }\n.gros-root .pz-hole { position: absolute; right: 24px; top: 22px; width: 44px; height: 40px; border-radius: 22px 22px 6px 6px; background: var(--gp-surface) }\n.gros-root .pz-egg { position: absolute; right: 30px; bottom: 14px; width: 32px; height: 32px; border-radius: 50%; border: 2px solid var(--gp-text); background: linear-gradient(var(--gp-primary, #dd1d1d) 50%, var(--gp-on-primary, #ffffff) 50%); transform: scale(0); transition: transform .4s cubic-bezier(.3,1.6,.5,1) .7s }\n.gros-root .pz-in.gros-on .pz-knob { transform: rotate(360deg) }\n.gros-root .pz-in.gros-on .pz-egg { transform: scale(1) }\n.gros-root .pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: var(--gp-primary, #dd1d1d); color: var(--gp-on-primary, #ffffff); font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s }\n.gros-root .pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere }\n.gros-root .gros-on > .pz-win { transform: translate(-50%, -50%) scale(1) }\n.gros-root .pz-in.gros-on > .pz-win { transition-delay: 1.2s }","interaction":{"kind":"reveal","picks":1,"cards":1,"nextClass":null},"boundSlots":["offerValue","offerSuffix"],"layout":"split","copy":{"heading":"One turn, one prize","body":"Turn the handle and see what drops","nextLabel":"Turn the handle"},"playMs":2500,"detected":{"colors":[{"literal":"#dd1d1d","count":2},{"literal":"#ffffff","count":2}],"classes":["pz-base","pz-dome","pz-egg","pz-hole","pz-in","pz-knob","pz-one","pz-play","pz-value","pz-win","pz-off"]}}$seed$::jsonb, 2, $seed$[{"severity":"note","message":"Hash links became the reviewed card runtime: 1 cards, 1 picks. Links no longer change the page address."}]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0207';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0208', 'magic-ball', 'Magic ball',
  'Shake the ball for an answer. It is always a good one.',
  'Game', array['game', 'mystery', 'welcome offer', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0208', 1, $seed$<div class="pz-one">
  <div class="pz-play">
    <a href="#pz-1"></a>
    <div class="pz-in" id="pz-1">
      <span class="pz-ball"><i class="pz-eight">8</i><i class="pz-answer"><span><b class="pz-value">10%</b> <span class="pz-off">Off</span></span></i></span>
    </div>
  </div>
</div>$seed$, $seed$.pz-one { display: flex; justify-content: center; }
.pz-play { position: relative; width: 190px; height: 190px; max-width: 100%; cursor: pointer; }
.pz-play a { position: absolute; inset: 0; z-index: 2; }
.pz-in { position: absolute; inset: 0; }
.pz-ball { position: absolute; inset: 0; border-radius: 50%; background: radial-gradient(circle at 32% 26%, #6b6b6b 0, #1c1c1c 38%, #050505 100%); box-shadow: 0 0 0 4px var(--gp-accent); }
.pz-eight, .pz-answer { position: absolute; left: 50%; top: 50%; width: 104px; height: 104px; margin: -52px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-style: normal; text-align: center; transition: opacity .4s .9s; }
.pz-eight { background: #fafafa; color: #111111; font-size: 60px; font-weight: 800; line-height: 1; }
.pz-answer { background: #dd1d1d; color: #ffffff; font-size: 15px; font-weight: 700; line-height: 1.1; opacity: 0; }
.pz-value { display: block; font-size: 24px; font-weight: 800; }
@keyframes pz-shake { 10%, 50% { transform: translate(-12px,4px) rotate(-8deg); } 30%, 70% { transform: translate(12px,-4px) rotate(8deg); } 90% { transform: translate(-4px,0); } }
.pz-in:target .pz-ball { animation: pz-shake .9s; }
.pz-in:target .pz-eight { opacity: 0; }
.pz-in:target .pz-answer { opacity: 1; }$seed$,
  $seed${"colors":[{"literal":"#dd1d1d","slot":"primary"},{"literal":"#ffffff","slot":"onPrimary"}],"texts":[{"className":"pz-value","slot":"offerValue"},{"className":"pz-off","slot":"offerSuffix"}],"nextClass":null,"layout":"split","copy":{"heading":"Is today your day?","body":"Ask the ball. Tap to shake it","nextLabel":"Shake it"},"playMs":2600}$seed$::jsonb, $seed${"html":"<div class=\"pz-one\">\n  <div class=\"pz-play\" data-gros-card=\"0\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-1\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-1\">\n      <span class=\"pz-ball\"><i class=\"pz-eight\">8</i><i class=\"pz-answer\"><span><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span></i></span>\n    </div>\n  </div>\n</div>","css":".gros-root .pz-one { display: flex; justify-content: center }\n.gros-root .pz-play { position: relative; width: 190px; height: 190px; max-width: 100%; cursor: pointer }\n.gros-root .pz-play a { position: absolute; inset: 0; z-index: 2 }\n.gros-root .pz-in { position: absolute; inset: 0 }\n.gros-root .pz-ball { position: absolute; inset: 0; border-radius: 50%; background: radial-gradient(circle at 32% 26%, #6b6b6b 0, #1c1c1c 38%, #050505 100%); box-shadow: 0 0 0 4px var(--gp-accent) }\n.gros-root .pz-eight, .gros-root .pz-answer { position: absolute; left: 50%; top: 50%; width: 104px; height: 104px; margin: -52px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-style: normal; text-align: center; transition: opacity .4s .9s }\n.gros-root .pz-eight { background: #fafafa; color: #111111; font-size: 60px; font-weight: 800; line-height: 1 }\n.gros-root .pz-answer { background: var(--gp-primary, #dd1d1d); color: var(--gp-on-primary, #ffffff); font-size: 15px; font-weight: 700; line-height: 1.1; opacity: 0 }\n.gros-root .pz-value { display: block; font-size: 24px; font-weight: 800 }\n@keyframes pz-shake { 10%, 50% { transform: translate(-12px,4px) rotate(-8deg) } 30%, 70% { transform: translate(12px,-4px) rotate(8deg) } 90% { transform: translate(-4px,0) } }\n.gros-root .pz-in.gros-on .pz-ball { animation: pz-shake .9s }\n.gros-root .pz-in.gros-on .pz-eight { opacity: 0 }\n.gros-root .pz-in.gros-on .pz-answer { opacity: 1 }","interaction":{"kind":"reveal","picks":1,"cards":1,"nextClass":null},"boundSlots":["offerValue","offerSuffix"],"layout":"split","copy":{"heading":"Is today your day?","body":"Ask the ball. Tap to shake it","nextLabel":"Shake it"},"playMs":2600,"detected":{"colors":[{"literal":"#050505","count":1},{"literal":"#111111","count":1},{"literal":"#1c1c1c","count":1},{"literal":"#6b6b6b","count":1},{"literal":"#dd1d1d","count":1},{"literal":"#fafafa","count":1},{"literal":"#ffffff","count":1}],"classes":["pz-answer","pz-ball","pz-eight","pz-in","pz-one","pz-play","pz-value","pz-off"]}}$seed$::jsonb, 2, $seed$[{"severity":"note","message":"Hash links became the reviewed card runtime: 1 cards, 1 picks. Links no longer change the page address."}]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0208';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0209', 'bubble-wrap', 'Bubble wrap',
  'Pop any three bubbles. Nobody can leave bubble wrap alone.',
  'Game', array['game', 'welcome offer', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0209', 1, $seed$<div class="pz-set">
  <div class="pz-card">
    <a href="#pz-1-1"></a><a href="#pz-1-2"></a><a href="#pz-1-3"></a>
    <div class="pz-in" id="pz-1-1"><div class="pz-in" id="pz-1-2"><div class="pz-in" id="pz-1-3">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div></div></div>
  </div>
  <div class="pz-card">
    <a href="#pz-2-1"></a><a href="#pz-2-2"></a><a href="#pz-2-3"></a>
    <div class="pz-in" id="pz-2-1"><div class="pz-in" id="pz-2-2"><div class="pz-in" id="pz-2-3">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div></div></div>
  </div>
  <div class="pz-card">
    <a href="#pz-3-1"></a><a href="#pz-3-2"></a><a href="#pz-3-3"></a>
    <div class="pz-in" id="pz-3-1"><div class="pz-in" id="pz-3-2"><div class="pz-in" id="pz-3-3">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div></div></div>
  </div>
  <div class="pz-card">
    <a href="#pz-4-1"></a><a href="#pz-4-2"></a><a href="#pz-4-3"></a>
    <div class="pz-in" id="pz-4-1"><div class="pz-in" id="pz-4-2"><div class="pz-in" id="pz-4-3">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div></div></div>
  </div>
  <div class="pz-card">
    <a href="#pz-5-1"></a><a href="#pz-5-2"></a><a href="#pz-5-3"></a>
    <div class="pz-in" id="pz-5-1"><div class="pz-in" id="pz-5-2"><div class="pz-in" id="pz-5-3">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div></div></div>
  </div>
  <div class="pz-card">
    <a href="#pz-6-1"></a><a href="#pz-6-2"></a><a href="#pz-6-3"></a>
    <div class="pz-in" id="pz-6-1"><div class="pz-in" id="pz-6-2"><div class="pz-in" id="pz-6-3">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div></div></div>
  </div>
  <div class="pz-card">
    <a href="#pz-7-1"></a><a href="#pz-7-2"></a><a href="#pz-7-3"></a>
    <div class="pz-in" id="pz-7-1"><div class="pz-in" id="pz-7-2"><div class="pz-in" id="pz-7-3">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div></div></div>
  </div>
  <div class="pz-card">
    <a href="#pz-8-1"></a><a href="#pz-8-2"></a><a href="#pz-8-3"></a>
    <div class="pz-in" id="pz-8-1"><div class="pz-in" id="pz-8-2"><div class="pz-in" id="pz-8-3">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div></div></div>
  </div>
  <div class="pz-card">
    <a href="#pz-9-1"></a><a href="#pz-9-2"></a><a href="#pz-9-3"></a>
    <div class="pz-in" id="pz-9-1"><div class="pz-in" id="pz-9-2"><div class="pz-in" id="pz-9-3">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div></div></div>
  </div>
  <div class="pz-card">
    <a href="#pz-10-1"></a><a href="#pz-10-2"></a><a href="#pz-10-3"></a>
    <div class="pz-in" id="pz-10-1"><div class="pz-in" id="pz-10-2"><div class="pz-in" id="pz-10-3">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div></div></div>
  </div>
  <div class="pz-card">
    <a href="#pz-11-1"></a><a href="#pz-11-2"></a><a href="#pz-11-3"></a>
    <div class="pz-in" id="pz-11-1"><div class="pz-in" id="pz-11-2"><div class="pz-in" id="pz-11-3">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div></div></div>
  </div>
  <div class="pz-card">
    <a href="#pz-12-1"></a><a href="#pz-12-2"></a><a href="#pz-12-3"></a>
    <div class="pz-in" id="pz-12-1"><div class="pz-in" id="pz-12-2"><div class="pz-in" id="pz-12-3">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div></div></div>
  </div>
</div>$seed$, $seed$.pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: #dd1d1d; color: #ffffff; font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s; }
.pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere; }
:target > .pz-win { transform: translate(-50%, -50%) scale(1); }
.pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px; }
.pz-card { position: relative; flex: none; }
.pz-card a { position: absolute; inset: 0; z-index: 2; }
.pz-in { position: absolute; inset: 0; transition: opacity .3s; }
.pz-in:target { z-index: 4; }
.pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s; }
.pz-card:hover .pz-art { transform: translateY(-5px); }
.gros-root.gros-revealed .pz-in:not(:target) { opacity: .3; }
.gros-root.gros-revealed .pz-in:not(:target) { opacity: 1; }
.pz-win { visibility: hidden; }
[id$="-3"]:target > .pz-win { visibility: visible; }
.pz-set { display: grid; grid-template-columns: repeat(6, 46px); gap: 8px; }
.pz-card { width: 46px; height: 46px; }
.pz-art { border-radius: 50%; background: radial-gradient(circle at 34% 28%, var(--gp-surface) 0 5px, transparent 9px), color-mix(in srgb, var(--gp-accent) 45%, transparent); box-shadow: inset 0 -5px 9px color-mix(in srgb, var(--gp-accent) 70%, transparent); }
.pz-in:target .pz-art { transform: scale(.82); background: transparent; box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--gp-accent) 60%, transparent); }$seed$,
  $seed${"colors":[{"literal":"#dd1d1d","slot":"primary"},{"literal":"#ffffff","slot":"onPrimary"}],"texts":[{"className":"pz-value","slot":"offerValue"},{"className":"pz-off","slot":"offerSuffix"}],"nextClass":null,"layout":"split","copy":{"heading":"Pop 3 bubbles","body":"Any three will do","nextLabel":"Pop one"},"playMs":1500}$seed$::jsonb, $seed${"html":"<div class=\"pz-set\">\n  <div class=\"pz-card\" data-gros-card=\"0\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-1-1\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"1\" data-gros-to=\"t-pz-1-2\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"2\" data-gros-to=\"t-pz-1-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-1-1\"><div class=\"pz-in\" id=\"t-pz-1-2\"><div class=\"pz-in\" id=\"t-pz-1-3\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div></div></div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"1\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-2-1\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"1\" data-gros-to=\"t-pz-2-2\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"2\" data-gros-to=\"t-pz-2-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-2-1\"><div class=\"pz-in\" id=\"t-pz-2-2\"><div class=\"pz-in\" id=\"t-pz-2-3\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div></div></div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"2\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-3-1\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"1\" data-gros-to=\"t-pz-3-2\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"2\" data-gros-to=\"t-pz-3-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-3-1\"><div class=\"pz-in\" id=\"t-pz-3-2\"><div class=\"pz-in\" id=\"t-pz-3-3\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div></div></div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"3\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-4-1\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"1\" data-gros-to=\"t-pz-4-2\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"2\" data-gros-to=\"t-pz-4-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-4-1\"><div class=\"pz-in\" id=\"t-pz-4-2\"><div class=\"pz-in\" id=\"t-pz-4-3\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div></div></div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"4\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-5-1\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"1\" data-gros-to=\"t-pz-5-2\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"2\" data-gros-to=\"t-pz-5-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-5-1\"><div class=\"pz-in\" id=\"t-pz-5-2\"><div class=\"pz-in\" id=\"t-pz-5-3\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div></div></div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"5\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-6-1\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"1\" data-gros-to=\"t-pz-6-2\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"2\" data-gros-to=\"t-pz-6-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-6-1\"><div class=\"pz-in\" id=\"t-pz-6-2\"><div class=\"pz-in\" id=\"t-pz-6-3\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div></div></div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"6\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-7-1\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"1\" data-gros-to=\"t-pz-7-2\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"2\" data-gros-to=\"t-pz-7-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-7-1\"><div class=\"pz-in\" id=\"t-pz-7-2\"><div class=\"pz-in\" id=\"t-pz-7-3\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div></div></div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"7\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-8-1\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"1\" data-gros-to=\"t-pz-8-2\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"2\" data-gros-to=\"t-pz-8-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-8-1\"><div class=\"pz-in\" id=\"t-pz-8-2\"><div class=\"pz-in\" id=\"t-pz-8-3\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div></div></div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"8\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-9-1\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"1\" data-gros-to=\"t-pz-9-2\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"2\" data-gros-to=\"t-pz-9-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-9-1\"><div class=\"pz-in\" id=\"t-pz-9-2\"><div class=\"pz-in\" id=\"t-pz-9-3\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div></div></div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"9\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-10-1\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"1\" data-gros-to=\"t-pz-10-2\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"2\" data-gros-to=\"t-pz-10-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-10-1\"><div class=\"pz-in\" id=\"t-pz-10-2\"><div class=\"pz-in\" id=\"t-pz-10-3\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div></div></div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"10\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-11-1\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"1\" data-gros-to=\"t-pz-11-2\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"2\" data-gros-to=\"t-pz-11-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-11-1\"><div class=\"pz-in\" id=\"t-pz-11-2\"><div class=\"pz-in\" id=\"t-pz-11-3\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div></div></div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"11\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-12-1\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"1\" data-gros-to=\"t-pz-12-2\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"2\" data-gros-to=\"t-pz-12-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-12-1\"><div class=\"pz-in\" id=\"t-pz-12-2\"><div class=\"pz-in\" id=\"t-pz-12-3\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div></div></div>\n  </div>\n</div>","css":".gros-root .pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: var(--gp-primary, #dd1d1d); color: var(--gp-on-primary, #ffffff); font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s }\n.gros-root .pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere }\n.gros-root .gros-on > .pz-win { transform: translate(-50%, -50%) scale(1) }\n.gros-root .pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px }\n.gros-root .pz-card { position: relative; flex: none }\n.gros-root .pz-card a { position: absolute; inset: 0; z-index: 2 }\n.gros-root .pz-in { position: absolute; inset: 0; transition: opacity .3s }\n.gros-root .pz-in.gros-on { z-index: 4 }\n.gros-root .pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s }\n.gros-root .pz-card:hover .pz-art { transform: translateY(-5px) }\n.gros-root.gros-revealed .pz-in:not(.gros-on) { opacity: .3 }\n.gros-root.gros-revealed .pz-in:not(.gros-on) { opacity: 1 }\n.gros-root .pz-win { visibility: hidden }\n.gros-root [id$=\"-3\"].gros-on > .pz-win { visibility: visible }\n.gros-root .pz-set { display: grid; grid-template-columns: repeat(6, 46px); gap: 8px }\n.gros-root .pz-card { width: 46px; height: 46px }\n.gros-root .pz-art { border-radius: 50%; background: radial-gradient(circle at 34% 28%, var(--gp-surface) 0 5px, transparent 9px), color-mix(in srgb, var(--gp-accent) 45%, transparent); box-shadow: inset 0 -5px 9px color-mix(in srgb, var(--gp-accent) 70%, transparent) }\n.gros-root .pz-in.gros-on .pz-art { transform: scale(.82); background: transparent; box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--gp-accent) 60%, transparent) }","interaction":{"kind":"reveal","picks":3,"cards":12,"nextClass":null},"boundSlots":["offerValue","offerSuffix"],"layout":"split","copy":{"heading":"Pop 3 bubbles","body":"Any three will do","nextLabel":"Pop one"},"playMs":1500,"detected":{"colors":[{"literal":"#dd1d1d","count":1},{"literal":"#ffffff","count":1}],"classes":["gros-revealed","gros-root","pz-art","pz-card","pz-in","pz-set","pz-value","pz-win","pz-off"]}}$seed$::jsonb, 2, $seed$[{"severity":"note","message":"Hash links became the reviewed card runtime: 12 cards, 3 picks. Links no longer change the page address."}]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0209';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0210', 'lucky-draw', 'Lucky draw',
  'Pick three numbered balls and the draw is yours.',
  'Game', array['game', 'lottery', 'welcome offer', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0210', 1, $seed$<div class="pz-set">
  <div class="pz-card">
    <a href="#pz-1-1"></a><a href="#pz-1-2"></a><a href="#pz-1-3"></a>
    <div class="pz-in" id="pz-1-1"><div class="pz-in" id="pz-1-2"><div class="pz-in" id="pz-1-3">
      <span class="pz-art">1</span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div></div></div>
  </div>
  <div class="pz-card">
    <a href="#pz-2-1"></a><a href="#pz-2-2"></a><a href="#pz-2-3"></a>
    <div class="pz-in" id="pz-2-1"><div class="pz-in" id="pz-2-2"><div class="pz-in" id="pz-2-3">
      <span class="pz-art">2</span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div></div></div>
  </div>
  <div class="pz-card">
    <a href="#pz-3-1"></a><a href="#pz-3-2"></a><a href="#pz-3-3"></a>
    <div class="pz-in" id="pz-3-1"><div class="pz-in" id="pz-3-2"><div class="pz-in" id="pz-3-3">
      <span class="pz-art">3</span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div></div></div>
  </div>
  <div class="pz-card">
    <a href="#pz-4-1"></a><a href="#pz-4-2"></a><a href="#pz-4-3"></a>
    <div class="pz-in" id="pz-4-1"><div class="pz-in" id="pz-4-2"><div class="pz-in" id="pz-4-3">
      <span class="pz-art">4</span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div></div></div>
  </div>
  <div class="pz-card">
    <a href="#pz-5-1"></a><a href="#pz-5-2"></a><a href="#pz-5-3"></a>
    <div class="pz-in" id="pz-5-1"><div class="pz-in" id="pz-5-2"><div class="pz-in" id="pz-5-3">
      <span class="pz-art">5</span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div></div></div>
  </div>
  <div class="pz-card">
    <a href="#pz-6-1"></a><a href="#pz-6-2"></a><a href="#pz-6-3"></a>
    <div class="pz-in" id="pz-6-1"><div class="pz-in" id="pz-6-2"><div class="pz-in" id="pz-6-3">
      <span class="pz-art">6</span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div></div></div>
  </div>
  <div class="pz-card">
    <a href="#pz-7-1"></a><a href="#pz-7-2"></a><a href="#pz-7-3"></a>
    <div class="pz-in" id="pz-7-1"><div class="pz-in" id="pz-7-2"><div class="pz-in" id="pz-7-3">
      <span class="pz-art">7</span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div></div></div>
  </div>
  <div class="pz-card">
    <a href="#pz-8-1"></a><a href="#pz-8-2"></a><a href="#pz-8-3"></a>
    <div class="pz-in" id="pz-8-1"><div class="pz-in" id="pz-8-2"><div class="pz-in" id="pz-8-3">
      <span class="pz-art">8</span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div></div></div>
  </div>
  <div class="pz-card">
    <a href="#pz-9-1"></a><a href="#pz-9-2"></a><a href="#pz-9-3"></a>
    <div class="pz-in" id="pz-9-1"><div class="pz-in" id="pz-9-2"><div class="pz-in" id="pz-9-3">
      <span class="pz-art">9</span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div></div></div>
  </div>
</div>$seed$, $seed$.pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: #dd1d1d; color: #ffffff; font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s; }
.pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere; }
:target > .pz-win { transform: translate(-50%, -50%) scale(1); }
.pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px; }
.pz-card { position: relative; flex: none; }
.pz-card a { position: absolute; inset: 0; z-index: 2; }
.pz-in { position: absolute; inset: 0; transition: opacity .3s; }
.pz-in:target { z-index: 4; }
.pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s; }
.pz-card:hover .pz-art { transform: translateY(-5px); }
.gros-root.gros-revealed .pz-in:not(:target) { opacity: .3; }
.gros-root.gros-revealed .pz-in:not(:target) { opacity: 1; }
.pz-win { visibility: hidden; }
[id$="-3"]:target > .pz-win { visibility: visible; }
.pz-set { width: 310px; max-width: 100%; margin: 0 auto; gap: 10px; }
.pz-card { width: 52px; height: 52px; }
.pz-art { border-radius: 50%; border: 3px solid var(--gp-accent); color: var(--gp-accent); font-size: 22px; font-weight: 800; line-height: 46px; text-align: center; }
.pz-in:target .pz-art { background: #dd1d1d; border-color: #dd1d1d; color: #ffffff; transform: scale(1.08); }$seed$,
  $seed${"colors":[{"literal":"#dd1d1d","slot":"primary"},{"literal":"#ffffff","slot":"onPrimary"}],"texts":[{"className":"pz-value","slot":"offerValue"},{"className":"pz-off","slot":"offerSuffix"}],"nextClass":null,"layout":"split","copy":{"heading":"Pick 3 lucky balls","body":"Your three numbers win","nextLabel":"Pick one for me"},"playMs":1500}$seed$::jsonb, $seed${"html":"<div class=\"pz-set\">\n  <div class=\"pz-card\" data-gros-card=\"0\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-1-1\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"1\" data-gros-to=\"t-pz-1-2\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"2\" data-gros-to=\"t-pz-1-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-1-1\"><div class=\"pz-in\" id=\"t-pz-1-2\"><div class=\"pz-in\" id=\"t-pz-1-3\">\n      <span class=\"pz-art\">1</span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div></div></div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"1\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-2-1\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"1\" data-gros-to=\"t-pz-2-2\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"2\" data-gros-to=\"t-pz-2-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-2-1\"><div class=\"pz-in\" id=\"t-pz-2-2\"><div class=\"pz-in\" id=\"t-pz-2-3\">\n      <span class=\"pz-art\">2</span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div></div></div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"2\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-3-1\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"1\" data-gros-to=\"t-pz-3-2\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"2\" data-gros-to=\"t-pz-3-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-3-1\"><div class=\"pz-in\" id=\"t-pz-3-2\"><div class=\"pz-in\" id=\"t-pz-3-3\">\n      <span class=\"pz-art\">3</span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div></div></div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"3\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-4-1\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"1\" data-gros-to=\"t-pz-4-2\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"2\" data-gros-to=\"t-pz-4-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-4-1\"><div class=\"pz-in\" id=\"t-pz-4-2\"><div class=\"pz-in\" id=\"t-pz-4-3\">\n      <span class=\"pz-art\">4</span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div></div></div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"4\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-5-1\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"1\" data-gros-to=\"t-pz-5-2\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"2\" data-gros-to=\"t-pz-5-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-5-1\"><div class=\"pz-in\" id=\"t-pz-5-2\"><div class=\"pz-in\" id=\"t-pz-5-3\">\n      <span class=\"pz-art\">5</span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div></div></div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"5\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-6-1\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"1\" data-gros-to=\"t-pz-6-2\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"2\" data-gros-to=\"t-pz-6-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-6-1\"><div class=\"pz-in\" id=\"t-pz-6-2\"><div class=\"pz-in\" id=\"t-pz-6-3\">\n      <span class=\"pz-art\">6</span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div></div></div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"6\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-7-1\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"1\" data-gros-to=\"t-pz-7-2\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"2\" data-gros-to=\"t-pz-7-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-7-1\"><div class=\"pz-in\" id=\"t-pz-7-2\"><div class=\"pz-in\" id=\"t-pz-7-3\">\n      <span class=\"pz-art\">7</span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div></div></div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"7\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-8-1\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"1\" data-gros-to=\"t-pz-8-2\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"2\" data-gros-to=\"t-pz-8-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-8-1\"><div class=\"pz-in\" id=\"t-pz-8-2\"><div class=\"pz-in\" id=\"t-pz-8-3\">\n      <span class=\"pz-art\">8</span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div></div></div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"8\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-9-1\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"1\" data-gros-to=\"t-pz-9-2\" aria-hidden=\"true\" tabindex=\"-1\"></a><a data-gros-step=\"2\" data-gros-to=\"t-pz-9-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-9-1\"><div class=\"pz-in\" id=\"t-pz-9-2\"><div class=\"pz-in\" id=\"t-pz-9-3\">\n      <span class=\"pz-art\">9</span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div></div></div>\n  </div>\n</div>","css":".gros-root .pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: var(--gp-primary, #dd1d1d); color: var(--gp-on-primary, #ffffff); font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s }\n.gros-root .pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere }\n.gros-root .gros-on > .pz-win { transform: translate(-50%, -50%) scale(1) }\n.gros-root .pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px }\n.gros-root .pz-card { position: relative; flex: none }\n.gros-root .pz-card a { position: absolute; inset: 0; z-index: 2 }\n.gros-root .pz-in { position: absolute; inset: 0; transition: opacity .3s }\n.gros-root .pz-in.gros-on { z-index: 4 }\n.gros-root .pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s }\n.gros-root .pz-card:hover .pz-art { transform: translateY(-5px) }\n.gros-root.gros-revealed .pz-in:not(.gros-on) { opacity: .3 }\n.gros-root.gros-revealed .pz-in:not(.gros-on) { opacity: 1 }\n.gros-root .pz-win { visibility: hidden }\n.gros-root [id$=\"-3\"].gros-on > .pz-win { visibility: visible }\n.gros-root .pz-set { width: 310px; max-width: 100%; margin: 0 auto; gap: 10px }\n.gros-root .pz-card { width: 52px; height: 52px }\n.gros-root .pz-art { border-radius: 50%; border: 3px solid var(--gp-accent); color: var(--gp-accent); font-size: 22px; font-weight: 800; line-height: 46px; text-align: center }\n.gros-root .pz-in.gros-on .pz-art { background: var(--gp-primary, #dd1d1d); border-color: var(--gp-primary, #dd1d1d); color: var(--gp-on-primary, #ffffff); transform: scale(1.08) }","interaction":{"kind":"reveal","picks":3,"cards":9,"nextClass":null},"boundSlots":["offerValue","offerSuffix"],"layout":"split","copy":{"heading":"Pick 3 lucky balls","body":"Your three numbers win","nextLabel":"Pick one for me"},"playMs":1500,"detected":{"colors":[{"literal":"#dd1d1d","count":3},{"literal":"#ffffff","count":2}],"classes":["gros-revealed","gros-root","pz-art","pz-card","pz-in","pz-set","pz-value","pz-win","pz-off"]}}$seed$::jsonb, 2, $seed$[{"severity":"note","message":"Hash links became the reviewed card runtime: 9 cards, 3 picks. Links no longer change the page address."}]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0210';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0212', 'pick-an-envelope', 'Pick an envelope',
  'A quiet, grown-up version of the gift box.',
  'Game', array['game', 'pick one', 'welcome offer', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0212', 1, $seed$<div class="pz-set">
  <div class="pz-card">
    <a href="#pz-1"></a>
    <div class="pz-in" id="pz-1">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-2"></a>
    <div class="pz-in" id="pz-2">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-3"></a>
    <div class="pz-in" id="pz-3">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
</div>$seed$, $seed$.pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px; }
.pz-card { position: relative; flex: none; }
.pz-card a { position: absolute; inset: 0; z-index: 2; }
.pz-in { position: absolute; inset: 0; transition: opacity .3s; }
.pz-in:target { z-index: 4; }
.pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s; }
.pz-card:hover .pz-art { transform: translateY(-5px); }
.gros-root.gros-revealed .pz-in:not(:target) { opacity: .3; }
.pz-card { width: 104px; height: 92px; }
.pz-art { --pz-a: url(data:image/webp;base64,UklGRsYDAABXRUJQVlA4TLkDAAAvv8AvEIAkSW7YZv7/bDshsIsFjkkEm8hWa6WkY1KhJGqQhBtMkPfpUIGEW10Hbts4ksbG9Wyf9bV5AOv89u8//1aB4gSXAfCMBhgugaNOOASABzVAYC6Qn9duuoJYwGh4WKMwx9MYeFpjOPr1j4+TehWh4XmNH9Eg4IGN0J4EIKRxFMXpe3itD4CJlzT7x3mTvAfyx3mTTWsXKIAQ/70KwTGnnN8rC4cQoH1wCCH66sBv6q5RCCEuPPsNC+PeARdjvSH6cKuVipzRCxJItWtSfRj44ynPuTyhBPi9m/5+CmT6APgVdkyKYTiNTAj6tFY0Rp6SFPFfW1GkPDARYnuNKpS4gGRV4ogaKAl12ns7Z22KocuFNyCs8l0lhJ3PgbLLryrRP/gtiF3O6hoYCU2oXf7mGgy0ckMJEq363TEgJJGVHTioz3uTQP4qxWxMKlzoxLEUVNwHA5YtNQ4E2SnGcaR4cR3Fy5KKGVsvuimkJxAf5dUzdQTxUV5MSgNYU9yGGikIUT4/pCcgp5j0kJ6DFOWzQ3oQYpTPDelRqFE+NaRPYy6RGdLDMET5wJCehiPKp4X0PCxRPiukB+KJ8kkhPRFXlI9JKpHYonxGSA/FF+UTQnoqxig/H9JjsUb52RrBeKP8ZEjPYnTzze0wUUwfPlMHbBQrui8Gr1JDFvGnj97XqoHMl3AHhhPgotWPH4Aa2N4rmZvGqIudUfvVXKkwZl28fVB+/tFQFsMuOuN+F99SFMNGqx5B7V3Qp1bDz34ufxnlxd79PcNUEMNuRHnx7Fooh1m3EomUbkrFMOpuImyfWDtKYdL9KN8M6T2FMGglxbRCelfr4L57Xi3KVyFdmvkIxq77/h2AkdrsU+GYNxjDUf7RIF0NYPp6r0QjpItX55mx8IlkK4oZNM7Uo56Qi3FdizHN6HW1BIexLQg1zIw9b/JwAKFPs0xYf5P9+DzKqQxSDpLf/4GxL84kUddHIzQ1iN3BmsPtaI1hdrim8DpeQ1i9QDM4vUIjGL1EE/i8RgPYvEh+XF4lOyYvkxuP18mMxQvlxeGVsmLwUjnRvVZGZC+WD9WrZUP0crnQvF4mJB8gD4pPkAXBR8gBaPscAWHchq6PkTZuA7fpg0T1IXq+SEQfvOWThGvj9tD7bP5UnE3/GLdHuokXPki4OHAVBiD69kVCIcDEccPQp2/RA4IlgVD4yzcJp9SxCzGK/ds3iW0YuZBD3TZuG8VxjBtJ3TZu5P3jdpoadta4qeePW3t++/efvyphAQA=); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat; }
.pz-in:target .pz-art { transform: translateY(-28px) rotate(-7deg); }
.pz-in:target > .pz-win { top: 72%; }
.pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: #dd1d1d; color: #ffffff; font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s; }
.pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere; }
:target > .pz-win { transform: translate(-50%, -50%) scale(1); }$seed$,
  $seed${"colors":[{"literal":"#dd1d1d","slot":"primary"},{"literal":"#ffffff","slot":"onPrimary"}],"texts":[{"className":"pz-value","slot":"offerValue"},{"className":"pz-off","slot":"offerSuffix"}],"nextClass":null,"layout":"split","copy":{"heading":"One is for you","body":"Open an envelope and see what is inside","nextLabel":"Open one for me"},"playMs":1600}$seed$::jsonb, $seed${"html":"<div class=\"pz-set\">\n  <div class=\"pz-card\" data-gros-card=\"0\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-1\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-1\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"1\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-2\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-2\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"2\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-3\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n</div>","css":".gros-root .pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px }\n.gros-root .pz-card { position: relative; flex: none }\n.gros-root .pz-card a { position: absolute; inset: 0; z-index: 2 }\n.gros-root .pz-in { position: absolute; inset: 0; transition: opacity .3s }\n.gros-root .pz-in.gros-on { z-index: 4 }\n.gros-root .pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s }\n.gros-root .pz-card:hover .pz-art { transform: translateY(-5px) }\n.gros-root.gros-revealed .pz-in:not(.gros-on) { opacity: .3 }\n.gros-root .pz-card { width: 104px; height: 92px }\n.gros-root .pz-art { --pz-a: url(data:image/webp;base64,UklGRsYDAABXRUJQVlA4TLkDAAAvv8AvEIAkSW7YZv7/bDshsIsFjkkEm8hWa6WkY1KhJGqQhBtMkPfpUIGEW10Hbts4ksbG9Wyf9bV5AOv89u8//1aB4gSXAfCMBhgugaNOOASABzVAYC6Qn9duuoJYwGh4WKMwx9MYeFpjOPr1j4+TehWh4XmNH9Eg4IGN0J4EIKRxFMXpe3itD4CJlzT7x3mTvAfyx3mTTWsXKIAQ/70KwTGnnN8rC4cQoH1wCCH66sBv6q5RCCEuPPsNC+PeARdjvSH6cKuVipzRCxJItWtSfRj44ynPuTyhBPi9m/5+CmT6APgVdkyKYTiNTAj6tFY0Rp6SFPFfW1GkPDARYnuNKpS4gGRV4ogaKAl12ns7Z22KocuFNyCs8l0lhJ3PgbLLryrRP/gtiF3O6hoYCU2oXf7mGgy0ckMJEq363TEgJJGVHTioz3uTQP4qxWxMKlzoxLEUVNwHA5YtNQ4E2SnGcaR4cR3Fy5KKGVsvuimkJxAf5dUzdQTxUV5MSgNYU9yGGikIUT4/pCcgp5j0kJ6DFOWzQ3oQYpTPDelRqFE+NaRPYy6RGdLDMET5wJCehiPKp4X0PCxRPiukB+KJ8kkhPRFXlI9JKpHYonxGSA/FF+UTQnoqxig/H9JjsUb52RrBeKP8ZEjPYnTzze0wUUwfPlMHbBQrui8Gr1JDFvGnj97XqoHMl3AHhhPgotWPH4Aa2N4rmZvGqIudUfvVXKkwZl28fVB+/tFQFsMuOuN+F99SFMNGqx5B7V3Qp1bDz34ufxnlxd79PcNUEMNuRHnx7Fooh1m3EomUbkrFMOpuImyfWDtKYdL9KN8M6T2FMGglxbRCelfr4L57Xi3KVyFdmvkIxq77/h2AkdrsU+GYNxjDUf7RIF0NYPp6r0QjpItX55mx8IlkK4oZNM7Uo56Qi3FdizHN6HW1BIexLQg1zIw9b/JwAKFPs0xYf5P9+DzKqQxSDpLf/4GxL84kUddHIzQ1iN3BmsPtaI1hdrim8DpeQ1i9QDM4vUIjGL1EE/i8RgPYvEh+XF4lOyYvkxuP18mMxQvlxeGVsmLwUjnRvVZGZC+WD9WrZUP0crnQvF4mJB8gD4pPkAXBR8gBaPscAWHchq6PkTZuA7fpg0T1IXq+SEQfvOWThGvj9tD7bP5UnE3/GLdHuokXPki4OHAVBiD69kVCIcDEccPQp2/RA4IlgVD4yzcJp9SxCzGK/ds3iW0YuZBD3TZuG8VxjBtJ3TZu5P3jdpoadta4qeePW3t++/efvyphAQA=); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat }\n.gros-root .pz-in.gros-on .pz-art { transform: translateY(-28px) rotate(-7deg) }\n.gros-root .pz-in.gros-on > .pz-win { top: 72% }\n.gros-root .pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: var(--gp-primary, #dd1d1d); color: var(--gp-on-primary, #ffffff); font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s }\n.gros-root .pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere }\n.gros-root .gros-on > .pz-win { transform: translate(-50%, -50%) scale(1) }","interaction":{"kind":"reveal","picks":1,"cards":3,"nextClass":null},"boundSlots":["offerValue","offerSuffix"],"layout":"split","copy":{"heading":"One is for you","body":"Open an envelope and see what is inside","nextLabel":"Open one for me"},"playMs":1600,"detected":{"colors":[{"literal":"#dd1d1d","count":1},{"literal":"#ffffff","count":1}],"classes":["gros-revealed","gros-root","pz-art","pz-card","pz-in","pz-set","pz-value","pz-win","pz-off"]}}$seed$::jsonb, 2, $seed$[{"severity":"note","message":"Hash links became the reviewed card runtime: 3 cards, 1 picks. Links no longer change the page address."}]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0212';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0213', 'piggy-bank', 'Break the piggy bank',
  'Savings, said without words. Good for value brands.',
  'Game', array['game', 'pick one', 'welcome offer', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0213', 1, $seed$<div class="pz-set">
  <div class="pz-card">
    <a href="#pz-1"></a>
    <div class="pz-in" id="pz-1">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-2"></a>
    <div class="pz-in" id="pz-2">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-3"></a>
    <div class="pz-in" id="pz-3">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
</div>$seed$, $seed$.pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px; }
.pz-card { position: relative; flex: none; }
.pz-card a { position: absolute; inset: 0; z-index: 2; }
.pz-in { position: absolute; inset: 0; transition: opacity .3s; }
.pz-in:target { z-index: 4; }
.pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s; }
.pz-card:hover .pz-art { transform: translateY(-5px); }
.gros-root.gros-revealed .pz-in:not(:target) { opacity: .3; }
.pz-card { width: 104px; height: 100px; }
.pz-art { --pz-a: url(data:image/webp;base64,UklGRkIEAABXRUJQVlA4TDUEAAAvv8AvEJAkSW4cSf7/b5cEAhCB0ywRaCJJzVdIiAhcREdE4AEt2MAFEtLS0jE/AfDf/386d8TyPI2rcwTi6jyNq3MEPq7N07g6R+D7zjyNq3MEhhfmaVydI/B0W57G1TkCE1flaVydIzB3T57G1TkC05fkadwCoa7HhZRK+b62Vvu+UlIK7rmUFDgCKwehHpc+lvqSezTF0zgecbnU2FRL7pKYI7B4AMqkweZWMvrmaZzNFT5+1BcuADgC66/mMIWf9jnTOBhhEi9o5nKYj5e0M1FucM4bOcLipPch3OCs1/F8nLaZ47qe5zoFrsJM4RJoSlx5N4dJi49GujmEWcxk0JrfjBkM8wyqMFVAc1ljv+RIPHXPmMFct5tbg/Y7jsJjeUIEZpNupAjRfIRIPDcHVOEtnDL09Sc4Vrka891ubh1qofsRnSFDzGKh7CYboGXCdmOY6UaYxVLei2NLy6hspjI4BJnFYumSLsSV2NQycFUnxwaMFEIZI10IehYHtgzA8/u4+G5dOGcWR7YMgDDdhQUEnLsWh7YeADjCduNn1ODYhgIAUNmCFzg+Du470JYFxJHE0SVp4wZ8csBxeNbGCaAbo2Y6Q7uADqgQUTi+Il1EAHmE4QJZFzdivTfHbMA4TcAPoPVeBA6qOSWEcp2AoosXQSucH2oHEQQeiUiwtAmoCKLPCIDAOQUExRmKLq4NIWrB7ByaRBx9ZmkT4AezcgjzM+RdQMxFYzTBGnw1SnJa4KixSIwkHCsvDYhcgVOHKGkWEDEUjdEOqN0sAE+PxGO8BRo3DRw5kSYRR/dATdMAXGnHQRER2FUWAFChp0HhPDkC+3oVAMCmQc0pIZRrbKyW8UlaIzbEa+SGZI3akKrRGzI1ZkNYY1fhC+G/+UL42zIMAICZH8MAAJjpYBbB4JH9MHhkHfQefHgmPqIPz8RvoPYgXkAgihcQDeT6xB588kR8RJ88Eb8B2wOyJ4aIyJ4YNnAXYRgAEGZ+DAMAwkwHZxGIvhA+vvpC+PhaA/4m8ovEgnSRtyBV5Jj9yCKQ++FV3n5oFdHbUVDOt+PVOXY3EhqK1WjagdrFGBdair1oF3o6eivSga5sJ8qDvkTNpyiXyrwZJTmF1tRMZyh8nU/H4PtyNgkXdPzJfOcGQM1chsIdXTuV9eCWnp3JenBPz05kGdzUs/NYBnf17DSWwW09M4vx4L6uP4l24caOmkM5cGcippAOXJuZCQyDm1N1P0Xh7oRfznICt7+cpnB/dTcFA5q7mQnw8n/24VJ30VsBAOpx6dsK60vuUVjMI6Gux4SUSvm+tlb7vlJSCua5DoHH7XT8tyOTpzuZPD2BylOdVJ6agOfxTjyPT0BtlqWdqM2ydAIQWRxaiywOIxKZI0kvInMkmQGIsGeWE2hOhD2znMCYlCsTMYpT+CDlykSM4hT+4xAA); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat; }
@keyframes pz-shake { 20% { transform: rotate(-11deg); } 40% { transform: rotate(10deg); } 60% { transform: rotate(-8deg); } 80% { transform: rotate(5deg); } }
.pz-in:target .pz-art { animation: pz-shake .5s; opacity: .25; transition-delay: .45s; }
.pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: #dd1d1d; color: #ffffff; font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s; }
.pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere; }
:target > .pz-win { transform: translate(-50%, -50%) scale(1); }$seed$,
  $seed${"colors":[{"literal":"#dd1d1d","slot":"primary"},{"literal":"#ffffff","slot":"onPrimary"}],"texts":[{"className":"pz-value","slot":"offerValue"},{"className":"pz-off","slot":"offerSuffix"}],"nextClass":null,"layout":"split","copy":{"heading":"Break the bank","body":"Pick a piggy. The savings are yours","nextLabel":"Break one for me"},"playMs":1600}$seed$::jsonb, $seed${"html":"<div class=\"pz-set\">\n  <div class=\"pz-card\" data-gros-card=\"0\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-1\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-1\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"1\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-2\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-2\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"2\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-3\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n</div>","css":".gros-root .pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px }\n.gros-root .pz-card { position: relative; flex: none }\n.gros-root .pz-card a { position: absolute; inset: 0; z-index: 2 }\n.gros-root .pz-in { position: absolute; inset: 0; transition: opacity .3s }\n.gros-root .pz-in.gros-on { z-index: 4 }\n.gros-root .pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s }\n.gros-root .pz-card:hover .pz-art { transform: translateY(-5px) }\n.gros-root.gros-revealed .pz-in:not(.gros-on) { opacity: .3 }\n.gros-root .pz-card { width: 104px; height: 100px }\n.gros-root .pz-art { --pz-a: url(data:image/webp;base64,UklGRkIEAABXRUJQVlA4TDUEAAAvv8AvEJAkSW4cSf7/b5cEAhCB0ywRaCJJzVdIiAhcREdE4AEt2MAFEtLS0jE/AfDf/386d8TyPI2rcwTi6jyNq3MEPq7N07g6R+D7zjyNq3MEhhfmaVydI/B0W57G1TkCE1flaVydIzB3T57G1TkC05fkadwCoa7HhZRK+b62Vvu+UlIK7rmUFDgCKwehHpc+lvqSezTF0zgecbnU2FRL7pKYI7B4AMqkweZWMvrmaZzNFT5+1BcuADgC66/mMIWf9jnTOBhhEi9o5nKYj5e0M1FucM4bOcLipPch3OCs1/F8nLaZ47qe5zoFrsJM4RJoSlx5N4dJi49GujmEWcxk0JrfjBkM8wyqMFVAc1ljv+RIPHXPmMFct5tbg/Y7jsJjeUIEZpNupAjRfIRIPDcHVOEtnDL09Sc4Vrka891ubh1qofsRnSFDzGKh7CYboGXCdmOY6UaYxVLei2NLy6hspjI4BJnFYumSLsSV2NQycFUnxwaMFEIZI10IehYHtgzA8/u4+G5dOGcWR7YMgDDdhQUEnLsWh7YeADjCduNn1ODYhgIAUNmCFzg+Du470JYFxJHE0SVp4wZ8csBxeNbGCaAbo2Y6Q7uADqgQUTi+Il1EAHmE4QJZFzdivTfHbMA4TcAPoPVeBA6qOSWEcp2AoosXQSucH2oHEQQeiUiwtAmoCKLPCIDAOQUExRmKLq4NIWrB7ByaRBx9ZmkT4AezcgjzM+RdQMxFYzTBGnw1SnJa4KixSIwkHCsvDYhcgVOHKGkWEDEUjdEOqN0sAE+PxGO8BRo3DRw5kSYRR/dATdMAXGnHQRER2FUWAFChp0HhPDkC+3oVAMCmQc0pIZRrbKyW8UlaIzbEa+SGZI3akKrRGzI1ZkNYY1fhC+G/+UL42zIMAICZH8MAAJjpYBbB4JH9MHhkHfQefHgmPqIPz8RvoPYgXkAgihcQDeT6xB588kR8RJ88Eb8B2wOyJ4aIyJ4YNnAXYRgAEGZ+DAMAwkwHZxGIvhA+vvpC+PhaA/4m8ovEgnSRtyBV5Jj9yCKQ++FV3n5oFdHbUVDOt+PVOXY3EhqK1WjagdrFGBdair1oF3o6eivSga5sJ8qDvkTNpyiXyrwZJTmF1tRMZyh8nU/H4PtyNgkXdPzJfOcGQM1chsIdXTuV9eCWnp3JenBPz05kGdzUs/NYBnf17DSWwW09M4vx4L6uP4l24caOmkM5cGcippAOXJuZCQyDm1N1P0Xh7oRfznICt7+cpnB/dTcFA5q7mQnw8n/24VJ30VsBAOpx6dsK60vuUVjMI6Gux4SUSvm+tlb7vlJSCua5DoHH7XT8tyOTpzuZPD2BylOdVJ6agOfxTjyPT0BtlqWdqM2ydAIQWRxaiywOIxKZI0kvInMkmQGIsGeWE2hOhD2znMCYlCsTMYpT+CDlykSM4hT+4xAA); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat }\n@keyframes pz-shake { 20% { transform: rotate(-11deg) } 40% { transform: rotate(10deg) } 60% { transform: rotate(-8deg) } 80% { transform: rotate(5deg) } }\n.gros-root .pz-in.gros-on .pz-art { animation: pz-shake .5s; opacity: .25; transition-delay: .45s }\n.gros-root .pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: var(--gp-primary, #dd1d1d); color: var(--gp-on-primary, #ffffff); font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s }\n.gros-root .pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere }\n.gros-root .gros-on > .pz-win { transform: translate(-50%, -50%) scale(1) }","interaction":{"kind":"reveal","picks":1,"cards":3,"nextClass":null},"boundSlots":["offerValue","offerSuffix"],"layout":"split","copy":{"heading":"Break the bank","body":"Pick a piggy. The savings are yours","nextLabel":"Break one for me"},"playMs":1600,"detected":{"colors":[{"literal":"#dd1d1d","count":1},{"literal":"#ffffff","count":1}],"classes":["gros-revealed","gros-root","pz-art","pz-card","pz-in","pz-set","pz-value","pz-win","pz-off"]}}$seed$::jsonb, 2, $seed$[{"severity":"note","message":"Hash links became the reviewed card runtime: 3 cards, 1 picks. Links no longer change the page address."}]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0213';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0214', 'choose-a-door', 'Choose a door',
  'Three doors and a little suspense.',
  'Game', array['game', 'pick one', 'welcome offer', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0214', 1, $seed$<div class="pz-set">
  <div class="pz-card">
    <a href="#pz-1"></a>
    <div class="pz-in" id="pz-1">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-2"></a>
    <div class="pz-in" id="pz-2">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-3"></a>
    <div class="pz-in" id="pz-3">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
</div>$seed$, $seed$.pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px; }
.pz-card { position: relative; flex: none; }
.pz-card a { position: absolute; inset: 0; z-index: 2; }
.pz-in { position: absolute; inset: 0; transition: opacity .3s; }
.pz-in:target { z-index: 4; }
.pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s; }
.pz-card:hover .pz-art { transform: translateY(-5px); }
.gros-root.gros-revealed .pz-in:not(:target) { opacity: .3; }
.pz-card { width: 84px; height: 126px; }
.pz-art { --pz-a: url(data:image/webp;base64,UklGRvQBAABXRUJQVlA4TOcBAAAvv8AvEIDYNpIjifnHfWZuq7rv/Uc4qm03bpJ2q3OEo5OAGIpXAiFYYvEhCMPfdPoO3EZSpNQy1u5BD37A8UtDbpZSGgwiFQjRgFbKchu0T2qkSqG23QbAbaBqgeTlSwqpXqh4L663SxMWXFt/b0BjBKISy5sGCa1CJA2T2n4kkm17aaDsKoT3RNCt6a5AIwWuPSi609YX4DgV5EXzsbOi+e4zSYNldwCTgY7kIo2WW8n68qt6NroBnA127Fl+hzUdqzfog3Rjp06Zm4QWp0SkWvG2X0yUutreCaet6MPRuiKXnnBaeiLEwoGdcFoa+U0sR+MKCadHmAJyeXqZcNoJ5oKBSDjtDJzeR7BrYAmnZ/9QeeiIhOPkM/77z39g5OrNecJpKaPaLZQyqt1IKaPa7XSSa84qI05LmdRurZrrWwFK74jTURCBFOetMIWEjNNaxuhnJ0YJxoQya6PZXfjUlQzrG6RXxrCHOT9TyLTOoWpjxJOs65a8UKTA1od/RFZC/c72OSTRiyx2oU3KDbaJm5FeZFcO/G5ZL1Nutlm6Udb2F9+m3HgbEr3INuOqiPv1z9UptY24PqW2D4F6k3UIpNTWIVFvuA2JetttSNSbb0MipbZ/u5dfHPz7j+NP2H7Hf1jz20EOAA==); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat; }
.pz-in { perspective: 500px; }
.pz-in:target .pz-art { transform: rotateY(-78deg); transform-origin: left; }
.pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: #dd1d1d; color: #ffffff; font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s; }
.pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere; }
:target > .pz-win { transform: translate(-50%, -50%) scale(1); }
.pz-in { background: color-mix(in srgb, var(--gp-accent) 16%, transparent); border-radius: 16px 16px 0 0; }$seed$,
  $seed${"colors":[{"literal":"#dd1d1d","slot":"primary"},{"literal":"#ffffff","slot":"onPrimary"}],"texts":[{"className":"pz-value","slot":"offerValue"},{"className":"pz-off","slot":"offerSuffix"}],"nextClass":null,"layout":"split","copy":{"heading":"Choose a door","body":"Something good is behind every one","nextLabel":"Open one for me"},"playMs":1600}$seed$::jsonb, $seed${"html":"<div class=\"pz-set\">\n  <div class=\"pz-card\" data-gros-card=\"0\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-1\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-1\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"1\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-2\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-2\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"2\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-3\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n</div>","css":".gros-root .pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px }\n.gros-root .pz-card { position: relative; flex: none }\n.gros-root .pz-card a { position: absolute; inset: 0; z-index: 2 }\n.gros-root .pz-in { position: absolute; inset: 0; transition: opacity .3s }\n.gros-root .pz-in.gros-on { z-index: 4 }\n.gros-root .pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s }\n.gros-root .pz-card:hover .pz-art { transform: translateY(-5px) }\n.gros-root.gros-revealed .pz-in:not(.gros-on) { opacity: .3 }\n.gros-root .pz-card { width: 84px; height: 126px }\n.gros-root .pz-art { --pz-a: url(data:image/webp;base64,UklGRvQBAABXRUJQVlA4TOcBAAAvv8AvEIDYNpIjifnHfWZuq7rv/Uc4qm03bpJ2q3OEo5OAGIpXAiFYYvEhCMPfdPoO3EZSpNQy1u5BD37A8UtDbpZSGgwiFQjRgFbKchu0T2qkSqG23QbAbaBqgeTlSwqpXqh4L663SxMWXFt/b0BjBKISy5sGCa1CJA2T2n4kkm17aaDsKoT3RNCt6a5AIwWuPSi609YX4DgV5EXzsbOi+e4zSYNldwCTgY7kIo2WW8n68qt6NroBnA127Fl+hzUdqzfog3Rjp06Zm4QWp0SkWvG2X0yUutreCaet6MPRuiKXnnBaeiLEwoGdcFoa+U0sR+MKCadHmAJyeXqZcNoJ5oKBSDjtDJzeR7BrYAmnZ/9QeeiIhOPkM/77z39g5OrNecJpKaPaLZQyqt1IKaPa7XSSa84qI05LmdRurZrrWwFK74jTURCBFOetMIWEjNNaxuhnJ0YJxoQya6PZXfjUlQzrG6RXxrCHOT9TyLTOoWpjxJOs65a8UKTA1od/RFZC/c72OSTRiyx2oU3KDbaJm5FeZFcO/G5ZL1Nutlm6Udb2F9+m3HgbEr3INuOqiPv1z9UptY24PqW2D4F6k3UIpNTWIVFvuA2JetttSNSbb0MipbZ/u5dfHPz7j+NP2H7Hf1jz20EOAA==); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat }\n.gros-root .pz-in { perspective: 500px }\n.gros-root .pz-in.gros-on .pz-art { transform: rotateY(-78deg); transform-origin: left }\n.gros-root .pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: var(--gp-primary, #dd1d1d); color: var(--gp-on-primary, #ffffff); font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s }\n.gros-root .pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere }\n.gros-root .gros-on > .pz-win { transform: translate(-50%, -50%) scale(1) }\n.gros-root .pz-in { background: color-mix(in srgb, var(--gp-accent) 16%, transparent); border-radius: 16px 16px 0 0 }","interaction":{"kind":"reveal","picks":1,"cards":3,"nextClass":null},"boundSlots":["offerValue","offerSuffix"],"layout":"split","copy":{"heading":"Choose a door","body":"Something good is behind every one","nextLabel":"Open one for me"},"playMs":1600,"detected":{"colors":[{"literal":"#dd1d1d","count":1},{"literal":"#ffffff","count":1}],"classes":["gros-revealed","gros-root","pz-art","pz-card","pz-in","pz-set","pz-value","pz-win","pz-off"]}}$seed$::jsonb, 2, $seed$[{"severity":"note","message":"Hash links became the reviewed card runtime: 3 cards, 1 picks. Links no longer change the page address."}]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0214';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0215', 'treasure-chest', 'Treasure chest',
  'Loot for gaming, sport and outdoor stores.',
  'Game', array['game', 'pick one', 'welcome offer', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0215', 1, $seed$<div class="pz-set">
  <div class="pz-card">
    <a href="#pz-1"></a>
    <div class="pz-in" id="pz-1">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-2"></a>
    <div class="pz-in" id="pz-2">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-3"></a>
    <div class="pz-in" id="pz-3">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
</div>$seed$, $seed$.pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px; }
.pz-card { position: relative; flex: none; }
.pz-card a { position: absolute; inset: 0; z-index: 2; }
.pz-in { position: absolute; inset: 0; transition: opacity .3s; }
.pz-in:target { z-index: 4; }
.pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s; }
.pz-card:hover .pz-art { transform: translateY(-5px); }
.gros-root.gros-revealed .pz-in:not(:target) { opacity: .3; }
.pz-card { width: 104px; height: 96px; }
.pz-art { --pz-a: url(data:image/webp;base64,UklGRiYCAABXRUJQVlA4TBkCAAAvv8AvEKDYSJIjSTL91R6aUVlx/D8CTW0r8fzVFpSxBDXIYQ06WMKdAM6sLm8CjP/9/1/NiVlc2NJ1ldIaB2utlOtIW3CL0TWIcdvRWFg7Nme0nsmlxura4WwxJlxc0RVsJbKkb7zcy3jpO5y2Ia4A3AOA4rSK5eLxKoDLaQ3m4vllAJftQMLHreALWoA5ePM+gMOOszzcDdo6jPu4HXx+lMCHdwLEQQIdQBzD0QL4IZbfg28dwTR6gMcOIAdNwKE8gS4g4pjfhs/CyEUbcMI4+oAVRW4jLiVxNAIeRKoTRTkWOoGVI1uRMcxvxTdTBFqBSHF7cUMYegHL4M3wDNmMjCDdjKYEhmbAEvgxRvgxPMHuxk5wunECSHejaY6hG7A5qx1rjp+GwNP4nGhHzNnt2HOyHTnntuPU586pdtSc147346NHhleI1HN+O/7c8Tm9fuAJZppMeLVJ03hqytIkGS9JVuaZxpum15gw3haNsfdYY+Z75m2IS6WRnoZ0rSSnIK5w4mfsPXbco+IpZOPrxssQ8Z4IMV5+C7Apw8YSnvmO6S0BO4JjC0h6RRJbwAogtQek+cyU2EPRHMci8J55WAR8Tq6CZ1hFzql21JxuR8+hHfxl4bv/dSD3bxQr/u+/v0TpdvScakfNyXbkHG+Hz5HqRtGcwbuxjES7GduIJLsXmzIMw1KdKMvIJS6V7kIrycn43/+/KQIA); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat; }
@keyframes pz-shake { 20% { transform: rotate(-11deg); } 40% { transform: rotate(10deg); } 60% { transform: rotate(-8deg); } 80% { transform: rotate(5deg); } }
.pz-in:target .pz-art { animation: pz-shake .5s; opacity: .25; transition-delay: .45s; }
.pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: #dd1d1d; color: #ffffff; font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s; }
.pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere; }
:target > .pz-win { transform: translate(-50%, -50%) scale(1); }$seed$,
  $seed${"colors":[{"literal":"#dd1d1d","slot":"primary"},{"literal":"#ffffff","slot":"onPrimary"}],"texts":[{"className":"pz-value","slot":"offerValue"},{"className":"pz-off","slot":"offerSuffix"}],"nextClass":null,"layout":"split","copy":{"heading":"Open a chest","body":"Pick one and keep the loot","nextLabel":"Open one for me"},"playMs":1600}$seed$::jsonb, $seed${"html":"<div class=\"pz-set\">\n  <div class=\"pz-card\" data-gros-card=\"0\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-1\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-1\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"1\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-2\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-2\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"2\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-3\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n</div>","css":".gros-root .pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px }\n.gros-root .pz-card { position: relative; flex: none }\n.gros-root .pz-card a { position: absolute; inset: 0; z-index: 2 }\n.gros-root .pz-in { position: absolute; inset: 0; transition: opacity .3s }\n.gros-root .pz-in.gros-on { z-index: 4 }\n.gros-root .pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s }\n.gros-root .pz-card:hover .pz-art { transform: translateY(-5px) }\n.gros-root.gros-revealed .pz-in:not(.gros-on) { opacity: .3 }\n.gros-root .pz-card { width: 104px; height: 96px }\n.gros-root .pz-art { --pz-a: url(data:image/webp;base64,UklGRiYCAABXRUJQVlA4TBkCAAAvv8AvEKDYSJIjSTL91R6aUVlx/D8CTW0r8fzVFpSxBDXIYQ06WMKdAM6sLm8CjP/9/1/NiVlc2NJ1ldIaB2utlOtIW3CL0TWIcdvRWFg7Nme0nsmlxura4WwxJlxc0RVsJbKkb7zcy3jpO5y2Ia4A3AOA4rSK5eLxKoDLaQ3m4vllAJftQMLHreALWoA5ePM+gMOOszzcDdo6jPu4HXx+lMCHdwLEQQIdQBzD0QL4IZbfg28dwTR6gMcOIAdNwKE8gS4g4pjfhs/CyEUbcMI4+oAVRW4jLiVxNAIeRKoTRTkWOoGVI1uRMcxvxTdTBFqBSHF7cUMYegHL4M3wDNmMjCDdjKYEhmbAEvgxRvgxPMHuxk5wunECSHejaY6hG7A5qx1rjp+GwNP4nGhHzNnt2HOyHTnntuPU586pdtSc147346NHhleI1HN+O/7c8Tm9fuAJZppMeLVJ03hqytIkGS9JVuaZxpum15gw3haNsfdYY+Z75m2IS6WRnoZ0rSSnIK5w4mfsPXbco+IpZOPrxssQ8Z4IMV5+C7Apw8YSnvmO6S0BO4JjC0h6RRJbwAogtQek+cyU2EPRHMci8J55WAR8Tq6CZ1hFzql21JxuR8+hHfxl4bv/dSD3bxQr/u+/v0TpdvScakfNyXbkHG+Hz5HqRtGcwbuxjES7GduIJLsXmzIMw1KdKMvIJS6V7kIrycn43/+/KQIA); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat }\n@keyframes pz-shake { 20% { transform: rotate(-11deg) } 40% { transform: rotate(10deg) } 60% { transform: rotate(-8deg) } 80% { transform: rotate(5deg) } }\n.gros-root .pz-in.gros-on .pz-art { animation: pz-shake .5s; opacity: .25; transition-delay: .45s }\n.gros-root .pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: var(--gp-primary, #dd1d1d); color: var(--gp-on-primary, #ffffff); font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s }\n.gros-root .pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere }\n.gros-root .gros-on > .pz-win { transform: translate(-50%, -50%) scale(1) }","interaction":{"kind":"reveal","picks":1,"cards":3,"nextClass":null},"boundSlots":["offerValue","offerSuffix"],"layout":"split","copy":{"heading":"Open a chest","body":"Pick one and keep the loot","nextLabel":"Open one for me"},"playMs":1600,"detected":{"colors":[{"literal":"#dd1d1d","count":1},{"literal":"#ffffff","count":1}],"classes":["gros-revealed","gros-root","pz-art","pz-card","pz-in","pz-set","pz-value","pz-win","pz-off"]}}$seed$::jsonb, 2, $seed$[{"severity":"note","message":"Hash links became the reviewed card runtime: 3 cards, 1 picks. Links no longer change the page address."}]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0215';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0216', 'fortune-cookie', 'Fortune cookie',
  'Crack one open. Sweet for food and gift stores.',
  'Game', array['game', 'pick one', 'welcome offer', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0216', 1, $seed$<div class="pz-set">
  <div class="pz-card">
    <a href="#pz-1"></a>
    <div class="pz-in" id="pz-1">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-2"></a>
    <div class="pz-in" id="pz-2">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-3"></a>
    <div class="pz-in" id="pz-3">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
</div>$seed$, $seed$.pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px; }
.pz-card { position: relative; flex: none; }
.pz-card a { position: absolute; inset: 0; z-index: 2; }
.pz-in { position: absolute; inset: 0; transition: opacity .3s; }
.pz-in:target { z-index: 4; }
.pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s; }
.pz-card:hover .pz-art { transform: translateY(-5px); }
.gros-root.gros-revealed .pz-in:not(:target) { opacity: .3; }
.pz-card { width: 104px; height: 96px; }
.pz-art { --pz-a: url(data:image/webp;base64,UklGRpoFAABXRUJQVlA4TI0FAAAvv8AvEPAtSZIlSZJt4f//truoqYiwed27I9BEkppv6NGAEHzgAhlxgYq4QEIMRAAl8xMA//f/P9Tp5w9GuXCUq32L362vXeUITn8hyqXr433fdQT9YQh3tMV+6ynBfhEilMHBnsPJb8GVwfFGCfIrMMfDpcYV5AfgyuJmX/GX4y7u15K+F3cxo1HsnZiLOa3L34c6FrNq/jLCx7yavwhzMbPmbyF8jO2yN6AuJrcOjcc9DO+LcMJgfpcFIwo9QalwTTQ0kqSiLnoUPqnUyRA1y8Q0ooCauzYYGpmIeYhIDwCYsrkQXRaH+fgIgCmbC30ehvn4KR4AcJ0LrROF+fjVo08AhB8L0aU5mIelJ8gToMrGQs1SUI2nvsMeAHAvFvo8A9H4VAtyBlTFQiMiKLzoSXIEIEwqtDKAxLu+JEfAdCpEZx23lxA9fgRUxUJnGfWx0WUnAI5Nhc4uF1uNJCcgTCp0Nkns1uwEuJ8KnT3MtKGRJ8D8VCjXaJyo6AEwP5UVSyTO9NgBMC8UGr6CmSFo+AEwL4b1tVLKcRzlah/RZxtcHGvlATA/gacEI3BMhafJPI6TnQPgZpl1BYWb1FPz9ChUpAJuNmlJ4bZAOU3gcEUqEHaLdTk0UjRsFvGmoSIVyB1GMWiliJqMEjhfkQrUBpdBs0BENcpbgOqA6nGaQzf1ENHyQQJXOhUwf5aRBC5SJuSn4IxQ4eGnR+foHSgr4HaSZvCYSeXjXWcMx6WWV+DMsQ6Bh8zx8L5lU9QWNKwieorP4ZwIjb16CDVr0KMFMDNDMzim0sN2MUPiYrcCOUIROBY+DvTICL0JZQXuAAeOucaZcgLD1ZZXzHRZCafEsTjUJwPkLvRoAbLJCDjlHs6VA/QyVBXRLUbAqWNxsE/amN2GogBuG4yAQ+ribNEmcb1PC1D3jIBD5uFw3ebuQ1Uxc8sKOOQ+judNxASwvAB5S8KhMDjfbeKY0CMF8e44cCgtLjS0R0ZAWYC4ouBQWlwpe9wMhhbEu6DJgbC4U/f4GVAVIJ75DGppcSvrYBjSsoJ4TwyHWlhcKztECnQLEE8E1NzgXt3hxLC8IN6Zgpr5uNjSBjcGugXII49W1MPVokHnsLyg5sBwKImLu1WDnwPdAtSBhNrB5d49ikEtK5gtXKgFrmfXeBJ0CnC/GVYxs09cE1EMLcQ3ASXRuN+5JqOgLIj5cKFWGNC95mTxClCIaFglMKH/DsgLjogSSupHQHpLhVEFeKhJpTAjv+WGMaRwUEApMKR4BxQFR1pQP4W8pdO4BfiVwpTOSxhaKPGN2xjuS6AouEc/qIe/liooeoJS4WFO/RaGVHG9t0D+jefxb7lpfAml8H8yTeGQ6ndQWRSBY6J+LpfAU/UGThKXwGPivoAMoilcpDqIviVy+AyuMj8ej2EFXBY2hnuLxVBwXcVQt2gKj9yjXgrnFngZLIdGbkPIayqDA61OCHFNRvBpD/UzsGs8goBmkYFeAz+AC+1uAg/uq32W9zETQDWIfQoGOgFkAzHbDJtAvX2sAdQ2B0Zyu82DTr7MozNAbVMt4O0SMJR6y3iPXOXCWG5W+aSH+It8OgfkKgeanUUCJrubWBf11zgwmuo9GtrlFk1mAfPX8D6id/gMpnOzRMNAbjcYDvO52cEngLPACtgo7AYXRhI9zkrYKew8w2YAM8OshK3CjJMwldtRVsJe7g/TMFfYQUbAZuaN8tkgkHaMz2E3dQcZDqOFHaIZrJd2iuEwnPsTrEMgIPdmGA7jme7zOGQkjhngc1hIHNtjHAIxmdumGexkboNxKETlbouRsJe79o7vUIjLlb1lFYPVzNGPfMUJRGZS3/AdBvuZUNqziGh8rSSD5Ewq78R6ihPISSiBd6RcyE/BKfzf//8XKwA=); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat; }
@keyframes pz-shake { 20% { transform: rotate(-11deg); } 40% { transform: rotate(10deg); } 60% { transform: rotate(-8deg); } 80% { transform: rotate(5deg); } }
.pz-in:target .pz-art { animation: pz-shake .5s; opacity: .25; transition-delay: .45s; }
.pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: #dd1d1d; color: #ffffff; font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s; }
.pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere; }
:target > .pz-win { transform: translate(-50%, -50%) scale(1); }$seed$,
  $seed${"colors":[{"literal":"#dd1d1d","slot":"primary"},{"literal":"#ffffff","slot":"onPrimary"}],"texts":[{"className":"pz-value","slot":"offerValue"},{"className":"pz-off","slot":"offerSuffix"}],"nextClass":null,"layout":"split","copy":{"heading":"Crack a cookie","body":"Your fortune looks good today","nextLabel":"Crack one for me"},"playMs":1600}$seed$::jsonb, $seed${"html":"<div class=\"pz-set\">\n  <div class=\"pz-card\" data-gros-card=\"0\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-1\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-1\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"1\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-2\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-2\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"2\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-3\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n</div>","css":".gros-root .pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px }\n.gros-root .pz-card { position: relative; flex: none }\n.gros-root .pz-card a { position: absolute; inset: 0; z-index: 2 }\n.gros-root .pz-in { position: absolute; inset: 0; transition: opacity .3s }\n.gros-root .pz-in.gros-on { z-index: 4 }\n.gros-root .pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s }\n.gros-root .pz-card:hover .pz-art { transform: translateY(-5px) }\n.gros-root.gros-revealed .pz-in:not(.gros-on) { opacity: .3 }\n.gros-root .pz-card { width: 104px; height: 96px }\n.gros-root .pz-art { --pz-a: url(data:image/webp;base64,UklGRpoFAABXRUJQVlA4TI0FAAAvv8AvEPAtSZIlSZJt4f//truoqYiwed27I9BEkppv6NGAEHzgAhlxgYq4QEIMRAAl8xMA//f/P9Tp5w9GuXCUq32L362vXeUITn8hyqXr433fdQT9YQh3tMV+6ynBfhEilMHBnsPJb8GVwfFGCfIrMMfDpcYV5AfgyuJmX/GX4y7u15K+F3cxo1HsnZiLOa3L34c6FrNq/jLCx7yavwhzMbPmbyF8jO2yN6AuJrcOjcc9DO+LcMJgfpcFIwo9QalwTTQ0kqSiLnoUPqnUyRA1y8Q0ooCauzYYGpmIeYhIDwCYsrkQXRaH+fgIgCmbC30ehvn4KR4AcJ0LrROF+fjVo08AhB8L0aU5mIelJ8gToMrGQs1SUI2nvsMeAHAvFvo8A9H4VAtyBlTFQiMiKLzoSXIEIEwqtDKAxLu+JEfAdCpEZx23lxA9fgRUxUJnGfWx0WUnAI5Nhc4uF1uNJCcgTCp0Nkns1uwEuJ8KnT3MtKGRJ8D8VCjXaJyo6AEwP5UVSyTO9NgBMC8UGr6CmSFo+AEwL4b1tVLKcRzlah/RZxtcHGvlATA/gacEI3BMhafJPI6TnQPgZpl1BYWb1FPz9ChUpAJuNmlJ4bZAOU3gcEUqEHaLdTk0UjRsFvGmoSIVyB1GMWiliJqMEjhfkQrUBpdBs0BENcpbgOqA6nGaQzf1ENHyQQJXOhUwf5aRBC5SJuSn4IxQ4eGnR+foHSgr4HaSZvCYSeXjXWcMx6WWV+DMsQ6Bh8zx8L5lU9QWNKwieorP4ZwIjb16CDVr0KMFMDNDMzim0sN2MUPiYrcCOUIROBY+DvTICL0JZQXuAAeOucaZcgLD1ZZXzHRZCafEsTjUJwPkLvRoAbLJCDjlHs6VA/QyVBXRLUbAqWNxsE/amN2GogBuG4yAQ+ribNEmcb1PC1D3jIBD5uFw3ebuQ1Uxc8sKOOQ+judNxASwvAB5S8KhMDjfbeKY0CMF8e44cCgtLjS0R0ZAWYC4ouBQWlwpe9wMhhbEu6DJgbC4U/f4GVAVIJ75DGppcSvrYBjSsoJ4TwyHWlhcKztECnQLEE8E1NzgXt3hxLC8IN6Zgpr5uNjSBjcGugXII49W1MPVokHnsLyg5sBwKImLu1WDnwPdAtSBhNrB5d49ikEtK5gtXKgFrmfXeBJ0CnC/GVYxs09cE1EMLcQ3ASXRuN+5JqOgLIj5cKFWGNC95mTxClCIaFglMKH/DsgLjogSSupHQHpLhVEFeKhJpTAjv+WGMaRwUEApMKR4BxQFR1pQP4W8pdO4BfiVwpTOSxhaKPGN2xjuS6AouEc/qIe/liooeoJS4WFO/RaGVHG9t0D+jefxb7lpfAml8H8yTeGQ6ndQWRSBY6J+LpfAU/UGThKXwGPivoAMoilcpDqIviVy+AyuMj8ej2EFXBY2hnuLxVBwXcVQt2gKj9yjXgrnFngZLIdGbkPIayqDA61OCHFNRvBpD/UzsGs8goBmkYFeAz+AC+1uAg/uq32W9zETQDWIfQoGOgFkAzHbDJtAvX2sAdQ2B0Zyu82DTr7MozNAbVMt4O0SMJR6y3iPXOXCWG5W+aSH+It8OgfkKgeanUUCJrubWBf11zgwmuo9GtrlFk1mAfPX8D6id/gMpnOzRMNAbjcYDvO52cEngLPACtgo7AYXRhI9zkrYKew8w2YAM8OshK3CjJMwldtRVsJe7g/TMFfYQUbAZuaN8tkgkHaMz2E3dQcZDqOFHaIZrJd2iuEwnPsTrEMgIPdmGA7jme7zOGQkjhngc1hIHNtjHAIxmdumGexkboNxKETlbouRsJe79o7vUIjLlb1lFYPVzNGPfMUJRGZS3/AdBvuZUNqziGh8rSSD5Ewq78R6ihPISSiBd6RcyE/BKfzf//8XKwA=); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat }\n@keyframes pz-shake { 20% { transform: rotate(-11deg) } 40% { transform: rotate(10deg) } 60% { transform: rotate(-8deg) } 80% { transform: rotate(5deg) } }\n.gros-root .pz-in.gros-on .pz-art { animation: pz-shake .5s; opacity: .25; transition-delay: .45s }\n.gros-root .pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: var(--gp-primary, #dd1d1d); color: var(--gp-on-primary, #ffffff); font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s }\n.gros-root .pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere }\n.gros-root .gros-on > .pz-win { transform: translate(-50%, -50%) scale(1) }","interaction":{"kind":"reveal","picks":1,"cards":3,"nextClass":null},"boundSlots":["offerValue","offerSuffix"],"layout":"split","copy":{"heading":"Crack a cookie","body":"Your fortune looks good today","nextLabel":"Crack one for me"},"playMs":1600,"detected":{"colors":[{"literal":"#dd1d1d","count":1},{"literal":"#ffffff","count":1}],"classes":["gros-revealed","gros-root","pz-art","pz-card","pz-in","pz-set","pz-value","pz-win","pz-off"]}}$seed$::jsonb, 2, $seed$[{"severity":"note","message":"Hash links became the reviewed card runtime: 3 cards, 1 picks. Links no longer change the page address."}]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0216';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0217', 'break-the-egg', 'Break the egg',
  'Made for Easter, fine all spring.',
  'Game', array['game', 'pick one', 'welcome offer', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0217', 1, $seed$<div class="pz-set">
  <div class="pz-card">
    <a href="#pz-1"></a>
    <div class="pz-in" id="pz-1">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-2"></a>
    <div class="pz-in" id="pz-2">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-3"></a>
    <div class="pz-in" id="pz-3">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-4"></a>
    <div class="pz-in" id="pz-4">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
</div>$seed$, $seed$.pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px; }
.pz-card { position: relative; flex: none; }
.pz-card a { position: absolute; inset: 0; z-index: 2; }
.pz-in { position: absolute; inset: 0; transition: opacity .3s; }
.pz-in:target { z-index: 4; }
.pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s; }
.pz-card:hover .pz-art { transform: translateY(-5px); }
.gros-root.gros-revealed .pz-in:not(:target) { opacity: .3; }
.pz-card { width: 74px; height: 96px; }
.pz-art { --pz-a: url(data:image/webp;base64,UklGRo4FAABXRUJQVlA4TIIFAAAvv8AvEKDYRpIkSaL+cldXRmV4xP2HCES1bWiOjb0GUoiiixJKqKGCEgLYz+bDgiSpijSPwFNgR0+ZgVb49/6vigkTUhvrfN9Zo6VgZFPCXBo4s28kxysS4spBmZ3iaL3blRv4yFaQ1bakDxfYl2ttEOHgErulMnALF9nyfYhquMyabrPXwXV2q+wkClpY7VEls9DElq2TbelcAlpZLBCmSGhmiaargnZWs4NJrCGANZ6sj+2EzdFHQwQN1hxZ4Vf3/VEOsLswP4t8Ni9OdxDGjk77QQNxbPAsUhDIalgNkcwHZsrLMy7T3nkkxLKc43FymQ3at/kuCdEsR+5bNn5BGsLZoFEec2PvSVw+OTKizN5FqD+BfDos3N01AGYwhFku6Smkk9PlEzOHDIp3mUs7Tz2JTO7x1Q/rWaQz0+UT9UY7O3/iTyOfjByk32wkHNt5ZHGoz1zbd6qJpAJzz8scl3v1zGYmmUSfv7bvl1NJ5jgdd7qfpPx2HyfZ6HCk03H867tSWTbyRKfjfh4GeiUQsC02MhfoepA76c/FuHA/Gnrbxoo4FFfasVdfqj9fCtJlI3NxheWr3nxpSpM+G5lLK2zf9OaLOwrftrEqNutvx26+NChRr43MRf0pXvRmQCa8bhuZS4q9zK9WfVIpIva5128jczmxF3nR+sUo6WUbPwoJcPoVZaLYTBXvb3HXRlYxkQfUWlF3etSp/fAyOJJw10Z3kpBKTUXPTS017w781FhftbF4giagx1o4m19XV3Prhpyc5WUbK5LQe+UFvXuFLttYk4AD8qx379DLNpZFth856t0W4rKNddHt430nvdtCX7bxg3SP/7GTVjxkjDf9JKy55EFrEUpINPNNcobPmKtGiBHR5EcJ0swIHUmAaEHiTTN7SEgBfBfR2vmmIL4rgMbnHupdG7+LANrs9eVTM0cIiAb4LqLZ8wt4CHN3R2hybHTseeKifcRMflcAGzqa5phoHz0zT4+ROkJ5BTrp77t+RQvjR5MTBm+wDyuwjzvrWoJpEN6zLv7DtyAeBXcuC4DKLUiGof2rvgGgt6DGrrfZgsz+FBC2DMKd0wKXWmhn03FnWzMpijRJx52JjqLK4JFA+bgzKg1Z9VHh7Jg3AXf2qIklhb0ZuLOHZQz550lqZuDOz6YmhNzxycjFnWvTYIUUO81Pk407Vy5zBNnDPGWxuPOX2aQC/KapPtckF3c+np7uj1v0r7M5PtS5uPOxaULieZ11MxlWaFRjcedKE0hNM6nqmeTizsX/Um+/Sf46m0NQEYw7l5+Szn63MLTyJMfizh+iAKobieHK/HjRuHPZS6CuD2EvOG5Lv7YQd21Mnc0NFaLRdNy5fqN0DhwfI7l03LkcpbYC5+IUSc/BnU+uoRX3kc9zZc9+2yTc+d0FcdmKGzr61pOchDu/uyDqeC9ua/Bvn3MS7vzugrAB2vzKuPoZtBiDO599gwKHMr7XGoc757y8L+ApqbjzTdShHbmaiTunvHr96eRmfM0CYLtDGDkfd5ZhH4wu/PkodgMp7dsttQZmuDZ2zgL6HjaVGkovDZ6LrG+m5347vXlmlT3Z1qJTcKnRaUoyOd09UUnz1E5N/0TM24DNSJeP82ZN2n3mJDl00obNdxk8YL7adeev5SMnHdo7j5y9SMtiS7mQMRWY3Kl3aXAf9ozRBcsUjZZJumOBIuCZLuG/o8mIlcai/Q3eYaG6BZexo6FVGDZp2RwZGEX6ctjCOcyk753wYyKqSifQ0FV6c0qRwesMZ2yNXkKWyvZqnKTzFwlvbUHMEkuJM9kUTVrJFlnsnMnrxY1k6yyBTrm6Vq1VnO61bLtQ9lNb6FslONlv5XzKuJBaG2OtA3DWGqO1FJxR5P33hD0=); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat; }
@keyframes pz-shake { 20% { transform: rotate(-11deg); } 40% { transform: rotate(10deg); } 60% { transform: rotate(-8deg); } 80% { transform: rotate(5deg); } }
.pz-in:target .pz-art { animation: pz-shake .5s; opacity: .25; transition-delay: .45s; }
.pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: #dd1d1d; color: #ffffff; font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s; }
.pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere; }
:target > .pz-win { transform: translate(-50%, -50%) scale(1); }$seed$,
  $seed${"colors":[{"literal":"#dd1d1d","slot":"primary"},{"literal":"#ffffff","slot":"onPrimary"}],"texts":[{"className":"pz-value","slot":"offerValue"},{"className":"pz-off","slot":"offerSuffix"}],"nextClass":null,"layout":"split","copy":{"heading":"Crack an egg","body":"A surprise is hiding inside","nextLabel":"Crack one for me"},"playMs":1600}$seed$::jsonb, $seed${"html":"<div class=\"pz-set\">\n  <div class=\"pz-card\" data-gros-card=\"0\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-1\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-1\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"1\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-2\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-2\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"2\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-3\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"3\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-4\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-4\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n</div>","css":".gros-root .pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px }\n.gros-root .pz-card { position: relative; flex: none }\n.gros-root .pz-card a { position: absolute; inset: 0; z-index: 2 }\n.gros-root .pz-in { position: absolute; inset: 0; transition: opacity .3s }\n.gros-root .pz-in.gros-on { z-index: 4 }\n.gros-root .pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s }\n.gros-root .pz-card:hover .pz-art { transform: translateY(-5px) }\n.gros-root.gros-revealed .pz-in:not(.gros-on) { opacity: .3 }\n.gros-root .pz-card { width: 74px; height: 96px }\n.gros-root .pz-art { --pz-a: url(data:image/webp;base64,UklGRo4FAABXRUJQVlA4TIIFAAAvv8AvEKDYRpIkSaL+cldXRmV4xP2HCES1bWiOjb0GUoiiixJKqKGCEgLYz+bDgiSpijSPwFNgR0+ZgVb49/6vigkTUhvrfN9Zo6VgZFPCXBo4s28kxysS4spBmZ3iaL3blRv4yFaQ1bakDxfYl2ttEOHgErulMnALF9nyfYhquMyabrPXwXV2q+wkClpY7VEls9DElq2TbelcAlpZLBCmSGhmiaargnZWs4NJrCGANZ6sj+2EzdFHQwQN1hxZ4Vf3/VEOsLswP4t8Ni9OdxDGjk77QQNxbPAsUhDIalgNkcwHZsrLMy7T3nkkxLKc43FymQ3at/kuCdEsR+5bNn5BGsLZoFEec2PvSVw+OTKizN5FqD+BfDos3N01AGYwhFku6Smkk9PlEzOHDIp3mUs7Tz2JTO7x1Q/rWaQz0+UT9UY7O3/iTyOfjByk32wkHNt5ZHGoz1zbd6qJpAJzz8scl3v1zGYmmUSfv7bvl1NJ5jgdd7qfpPx2HyfZ6HCk03H867tSWTbyRKfjfh4GeiUQsC02MhfoepA76c/FuHA/Gnrbxoo4FFfasVdfqj9fCtJlI3NxheWr3nxpSpM+G5lLK2zf9OaLOwrftrEqNutvx26+NChRr43MRf0pXvRmQCa8bhuZS4q9zK9WfVIpIva5128jczmxF3nR+sUo6WUbPwoJcPoVZaLYTBXvb3HXRlYxkQfUWlF3etSp/fAyOJJw10Z3kpBKTUXPTS017w781FhftbF4giagx1o4m19XV3Prhpyc5WUbK5LQe+UFvXuFLttYk4AD8qx379DLNpZFth856t0W4rKNddHt430nvdtCX7bxg3SP/7GTVjxkjDf9JKy55EFrEUpINPNNcobPmKtGiBHR5EcJ0swIHUmAaEHiTTN7SEgBfBfR2vmmIL4rgMbnHupdG7+LANrs9eVTM0cIiAb4LqLZ8wt4CHN3R2hybHTseeKifcRMflcAGzqa5phoHz0zT4+ROkJ5BTrp77t+RQvjR5MTBm+wDyuwjzvrWoJpEN6zLv7DtyAeBXcuC4DKLUiGof2rvgGgt6DGrrfZgsz+FBC2DMKd0wKXWmhn03FnWzMpijRJx52JjqLK4JFA+bgzKg1Z9VHh7Jg3AXf2qIklhb0ZuLOHZQz550lqZuDOz6YmhNzxycjFnWvTYIUUO81Pk407Vy5zBNnDPGWxuPOX2aQC/KapPtckF3c+np7uj1v0r7M5PtS5uPOxaULieZ11MxlWaFRjcedKE0hNM6nqmeTizsX/Um+/Sf46m0NQEYw7l5+Szn63MLTyJMfizh+iAKobieHK/HjRuHPZS6CuD2EvOG5Lv7YQd21Mnc0NFaLRdNy5fqN0DhwfI7l03LkcpbYC5+IUSc/BnU+uoRX3kc9zZc9+2yTc+d0FcdmKGzr61pOchDu/uyDqeC9ua/Bvn3MS7vzugrAB2vzKuPoZtBiDO599gwKHMr7XGoc757y8L+ApqbjzTdShHbmaiTunvHr96eRmfM0CYLtDGDkfd5ZhH4wu/PkodgMp7dsttQZmuDZ2zgL6HjaVGkovDZ6LrG+m5347vXlmlT3Z1qJTcKnRaUoyOd09UUnz1E5N/0TM24DNSJeP82ZN2n3mJDl00obNdxk8YL7adeev5SMnHdo7j5y9SMtiS7mQMRWY3Kl3aXAf9ozRBcsUjZZJumOBIuCZLuG/o8mIlcai/Q3eYaG6BZexo6FVGDZp2RwZGEX6ctjCOcyk753wYyKqSifQ0FV6c0qRwesMZ2yNXkKWyvZqnKTzFwlvbUHMEkuJM9kUTVrJFlnsnMnrxY1k6yyBTrm6Vq1VnO61bLtQ9lNb6FslONlv5XzKuJBaG2OtA3DWGqO1FJxR5P33hD0=); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat }\n@keyframes pz-shake { 20% { transform: rotate(-11deg) } 40% { transform: rotate(10deg) } 60% { transform: rotate(-8deg) } 80% { transform: rotate(5deg) } }\n.gros-root .pz-in.gros-on .pz-art { animation: pz-shake .5s; opacity: .25; transition-delay: .45s }\n.gros-root .pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: var(--gp-primary, #dd1d1d); color: var(--gp-on-primary, #ffffff); font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s }\n.gros-root .pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere }\n.gros-root .gros-on > .pz-win { transform: translate(-50%, -50%) scale(1) }","interaction":{"kind":"reveal","picks":1,"cards":4,"nextClass":null},"boundSlots":["offerValue","offerSuffix"],"layout":"split","copy":{"heading":"Crack an egg","body":"A surprise is hiding inside","nextLabel":"Crack one for me"},"playMs":1600,"detected":{"colors":[{"literal":"#dd1d1d","count":1},{"literal":"#ffffff","count":1}],"classes":["gros-revealed","gros-root","pz-art","pz-card","pz-in","pz-set","pz-value","pz-win","pz-off"]}}$seed$::jsonb, 2, $seed$[{"severity":"note","message":"Hash links became the reviewed card runtime: 4 cards, 1 picks. Links no longer change the page address."}]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0217';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0218', 'pop-a-balloon', 'Pop a balloon',
  'Birthdays, launches and kids’ stores.',
  'Game', array['game', 'pick one', 'welcome offer', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0218', 1, $seed$<div class="pz-set">
  <div class="pz-card">
    <a href="#pz-1"></a>
    <div class="pz-in" id="pz-1">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-2"></a>
    <div class="pz-in" id="pz-2">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-3"></a>
    <div class="pz-in" id="pz-3">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-4"></a>
    <div class="pz-in" id="pz-4">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
</div>$seed$, $seed$.pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px; }
.pz-card { position: relative; flex: none; }
.pz-card a { position: absolute; inset: 0; z-index: 2; }
.pz-in { position: absolute; inset: 0; transition: opacity .3s; }
.pz-in:target { z-index: 4; }
.pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s; }
.pz-card:hover .pz-art { transform: translateY(-5px); }
.gros-root.gros-revealed .pz-in:not(:target) { opacity: .3; }
.pz-card { width: 76px; height: 112px; }
.pz-art { --pz-a: url(data:image/webp;base64,UklGRlIEAABXRUJQVlA4TEYEAAAvv8AvEKDgNpIkSeL/390V6Vlh5nPtAhGIatuQpQYqSCGEDmJIoogUE0EDW6s55zNs2zYMtSBr+wn6X0qECam0Z6x1AM5a42klBSMrIkJpC+OsVoJsBnNl4AsZxfFON0I7+FpOi3UumHLw5Zxim+AeXMkTeAdYGLiWWeGHG7ia4e2ohut5rBlWPgTkK1yLGQjJtF5KH2LyZSOiISpN6lADYRlahluIy/EqwofAfNE0EJqsIUOn6BMQnNjg1ZMMY6Zv8Rs+5l7eEPQzee1j8ah9Mb5i6NS1X0vDYe/NH0Xn2C1gcDY1H03RU/gaUNHEeAxDD90FIhh1UwqjQQzu5Wgs7A3HcTRKXwQeTiWHY9hs5MUJviJ2OGQ0TMPdHMmkZuMNBnNl4XoqEvvSUOUgIpbIG7H0aZiGlLxAYjSOPQxREJTIY0bEw3ALSZk4fDT6PFhBWLzg3ZAj4mVN2vN48+jJW/rtHTEQmI5CJ+PTE+xBZDSJmlDHrSAzFQTbl5tDaBbn4C83samA59ATLP8OAHQM4g94p2GQmyMpxGSLEx0MRAo14JOKDaBS2AF9fk/OhmDvzsRFA5ZBTpzOArKTGbwB73TW4bwI2A2o09kP5+MEdHLmNWcAmkC8e1HxRAI1YE8vJp5K4A3o0wvE5wXAbkAe8HwO30cnL+JA5gN6H5tgB6oAu09M0AOvgLhPTuADU0Dep17BfgF1n351zaAgfZ83oT/pBl4kkD/J/MlgRkAzjJmGisx9Fpr7JbD3+e38Xz+3++GXcG3aeffpdvo+1U7dJ9vJ+3g7fh9tR+9DtptFAeluOoHsJq/rf6AoIdPMoIhUM5WBNWMJuo8eCkn2kimIa+VICqRaKRQT9Tv5NEXpitqdK2y3LoWiIraPI1mQ6CNRWl4bg+OwNgzlpbooFBiuuvIwSoy6Ho6izEQPgVJTLTSKjZgOhuRC1DawFCXHXD7HUHbcj8dRejKdTJ/wr2Oiv5bJ/iRqSW7+ihDK/SRqirs8TqCumE1jGWqLmiyGor6ITqIJqkz6MSRqjZkMlqHeiE6gCapOutucRO3Ry5eaogUS9h4r0A6Ra5eKoDViV348hlaJm28zAm0TFvabrMBoobAw32IERlvFvW/wBEabxZR7xymG1gsLPecJgnaMSs9/5nuSok0jXJkTqwVBC0e58gF8xSlaOw0AoNHe8Z8Hvjb88Wzw1iR8JJdG3SdHd6bhkF4Zh2N8YdicGbwvCQ/JdVH3xNFtaXhML4vDIL4qbCYM3pSEUXJR1M04uicNwzTaNgUA4DO0dtgCAEi0dwIAwOLFKQAAhRbPAwBgaPF+vJDNmV8DujkNACA2JwEA9OYYAIC//4Nc/+g2X8Stv9TfoqU2X/I3//lzmc0RHwCAbf7p9Y8CAEBvju7/8GtgN8cBALzNKQAAtThsAQDE9tvivTEfAEBuvx1ZHJLLvyOEhK/R8vH0Ow==); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat; }
.pz-in:target .pz-art { transform: scale(1.35); opacity: 0; }
.pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: #dd1d1d; color: #ffffff; font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s; }
.pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere; }
:target > .pz-win { transform: translate(-50%, -50%) scale(1); }
@keyframes pz-float { 50% { transform: translateY(-9px); } }
.pz-in { animation: pz-float 3.4s ease-in-out infinite; }
.pz-in:target { animation: none; }
.pz-card:nth-child(even) { margin-top: 24px; }
.pz-card:nth-child(even) .pz-in { animation-delay: -1.6s; }
.pz-art { -webkit-mask-size: auto 100%; mask-size: auto 100%; }$seed$,
  $seed${"colors":[{"literal":"#dd1d1d","slot":"primary"},{"literal":"#ffffff","slot":"onPrimary"}],"texts":[{"className":"pz-value","slot":"offerValue"},{"className":"pz-off","slot":"offerSuffix"}],"nextClass":null,"layout":"split","copy":{"heading":"Pop a balloon","body":"There is a treat in every one","nextLabel":"Pop one for me"},"playMs":1600}$seed$::jsonb, $seed${"html":"<div class=\"pz-set\">\n  <div class=\"pz-card\" data-gros-card=\"0\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-1\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-1\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"1\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-2\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-2\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"2\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-3\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"3\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-4\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-4\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n</div>","css":".gros-root .pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px }\n.gros-root .pz-card { position: relative; flex: none }\n.gros-root .pz-card a { position: absolute; inset: 0; z-index: 2 }\n.gros-root .pz-in { position: absolute; inset: 0; transition: opacity .3s }\n.gros-root .pz-in.gros-on { z-index: 4 }\n.gros-root .pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s }\n.gros-root .pz-card:hover .pz-art { transform: translateY(-5px) }\n.gros-root.gros-revealed .pz-in:not(.gros-on) { opacity: .3 }\n.gros-root .pz-card { width: 76px; height: 112px }\n.gros-root .pz-art { --pz-a: url(data:image/webp;base64,UklGRlIEAABXRUJQVlA4TEYEAAAvv8AvEKDgNpIkSeL/390V6Vlh5nPtAhGIatuQpQYqSCGEDmJIoogUE0EDW6s55zNs2zYMtSBr+wn6X0qECam0Z6x1AM5a42klBSMrIkJpC+OsVoJsBnNl4AsZxfFON0I7+FpOi3UumHLw5Zxim+AeXMkTeAdYGLiWWeGHG7ia4e2ohut5rBlWPgTkK1yLGQjJtF5KH2LyZSOiISpN6lADYRlahluIy/EqwofAfNE0EJqsIUOn6BMQnNjg1ZMMY6Zv8Rs+5l7eEPQzee1j8ah9Mb5i6NS1X0vDYe/NH0Xn2C1gcDY1H03RU/gaUNHEeAxDD90FIhh1UwqjQQzu5Wgs7A3HcTRKXwQeTiWHY9hs5MUJviJ2OGQ0TMPdHMmkZuMNBnNl4XoqEvvSUOUgIpbIG7H0aZiGlLxAYjSOPQxREJTIY0bEw3ALSZk4fDT6PFhBWLzg3ZAj4mVN2vN48+jJW/rtHTEQmI5CJ+PTE+xBZDSJmlDHrSAzFQTbl5tDaBbn4C83samA59ATLP8OAHQM4g94p2GQmyMpxGSLEx0MRAo14JOKDaBS2AF9fk/OhmDvzsRFA5ZBTpzOArKTGbwB73TW4bwI2A2o09kP5+MEdHLmNWcAmkC8e1HxRAI1YE8vJp5K4A3o0wvE5wXAbkAe8HwO30cnL+JA5gN6H5tgB6oAu09M0AOvgLhPTuADU0Dep17BfgF1n351zaAgfZ83oT/pBl4kkD/J/MlgRkAzjJmGisx9Fpr7JbD3+e38Xz+3++GXcG3aeffpdvo+1U7dJ9vJ+3g7fh9tR+9DtptFAeluOoHsJq/rf6AoIdPMoIhUM5WBNWMJuo8eCkn2kimIa+VICqRaKRQT9Tv5NEXpitqdK2y3LoWiIraPI1mQ6CNRWl4bg+OwNgzlpbooFBiuuvIwSoy6Ho6izEQPgVJTLTSKjZgOhuRC1DawFCXHXD7HUHbcj8dRejKdTJ/wr2Oiv5bJ/iRqSW7+ihDK/SRqirs8TqCumE1jGWqLmiyGor6ITqIJqkz6MSRqjZkMlqHeiE6gCapOutucRO3Ry5eaogUS9h4r0A6Ra5eKoDViV348hlaJm28zAm0TFvabrMBoobAw32IERlvFvW/wBEabxZR7xymG1gsLPecJgnaMSs9/5nuSok0jXJkTqwVBC0e58gF8xSlaOw0AoNHe8Z8Hvjb88Wzw1iR8JJdG3SdHd6bhkF4Zh2N8YdicGbwvCQ/JdVH3xNFtaXhML4vDIL4qbCYM3pSEUXJR1M04uicNwzTaNgUA4DO0dtgCAEi0dwIAwOLFKQAAhRbPAwBgaPF+vJDNmV8DujkNACA2JwEA9OYYAIC//4Nc/+g2X8Stv9TfoqU2X/I3//lzmc0RHwCAbf7p9Y8CAEBvju7/8GtgN8cBALzNKQAAtThsAQDE9tvivTEfAEBuvx1ZHJLLvyOEhK/R8vH0Ow==); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat }\n.gros-root .pz-in.gros-on .pz-art { transform: scale(1.35); opacity: 0 }\n.gros-root .pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: var(--gp-primary, #dd1d1d); color: var(--gp-on-primary, #ffffff); font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s }\n.gros-root .pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere }\n.gros-root .gros-on > .pz-win { transform: translate(-50%, -50%) scale(1) }\n@keyframes pz-float { 50% { transform: translateY(-9px) } }\n.gros-root .pz-in { animation: pz-float 3.4s ease-in-out infinite }\n.gros-root .pz-in.gros-on { animation: none }\n.gros-root .pz-card:nth-child(even) { margin-top: 24px }\n.gros-root .pz-card:nth-child(even) .pz-in { animation-delay: -1.6s }\n.gros-root .pz-art { -webkit-mask-size: auto 100%; mask-size: auto 100% }","interaction":{"kind":"reveal","picks":1,"cards":4,"nextClass":null},"boundSlots":["offerValue","offerSuffix"],"layout":"split","copy":{"heading":"Pop a balloon","body":"There is a treat in every one","nextLabel":"Pop one for me"},"playMs":1600,"detected":{"colors":[{"literal":"#dd1d1d","count":1},{"literal":"#ffffff","count":1}],"classes":["gros-revealed","gros-root","pz-art","pz-card","pz-in","pz-set","pz-value","pz-win","pz-off"]}}$seed$::jsonb, 2, $seed$[{"severity":"note","message":"Hash links became the reviewed card runtime: 4 cards, 1 picks. Links no longer change the page address."}]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0218';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0219', 'wish-on-a-star', 'Wish on a star',
  'Calm and pretty. Good for beauty and jewellery.',
  'Game', array['game', 'pick one', 'welcome offer', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0219', 1, $seed$<div class="pz-set">
  <div class="pz-card">
    <a href="#pz-1"></a>
    <div class="pz-in" id="pz-1">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-2"></a>
    <div class="pz-in" id="pz-2">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-3"></a>
    <div class="pz-in" id="pz-3">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-4"></a>
    <div class="pz-in" id="pz-4">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-5"></a>
    <div class="pz-in" id="pz-5">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
</div>$seed$, $seed$.pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px; }
.pz-card { position: relative; flex: none; }
.pz-card a { position: absolute; inset: 0; z-index: 2; }
.pz-in { position: absolute; inset: 0; transition: opacity .3s; }
.pz-in:target { z-index: 4; }
.pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s; }
.pz-card:hover .pz-art { transform: translateY(-5px); }
.gros-root.gros-revealed .pz-in:not(:target) { opacity: .3; }
.pz-card { width: 62px; height: 62px; }
.pz-art { --pz-a: url(data:image/webp;base64,UklGRswDAABXRUJQVlA4TL8DAAAvv8AvEJDktpEgSfz/t6e7OivS4dMuEIGYthXNbhRCCCGGKIYhj08QRgqfI4e2bQYSJMltm4UjPB5lHgGCVXo7/zY0jsYgLx7wPxr0/tn/arV/xO9g6VD/obHOkU+BynHNU4zbOJ7/2Lza9APcmq4Oy1+B0vQzXJmuDuPvYGO6OixPAoXp33BdujqMZ8G2dHVYngbK0mdwVbo6jOfBpnR1WL4JFKXP4Zp0dRjfBVvS1WH5NlCSfgdXpKvD+D7YkK4Oy4lAQfo9XI+uDuNMsB1dHZZTgXL0DFyNrg7jXLAZXR2Wk4Fi9Bxci64O42ywFV0dltOBUvQsXImuDuN8sBFdHZY3AoXoebgOXR3GO8E2dF3YJZRxTwiQSulb0UpJEMLjjBJ3xf30cUcBSIVaWz+vWa1RSYC/+5FRsu9+yr8fZ5+HqI316zRrNL54nnO0ft1mH89nAL90g4fzA2q3rx+xd/AzpndM//T/pT9SX/Q0brCNY5/HLUwXNvza6yd1ZUh+7zfKrpFP45TKCiucs8Z0Y8dPRV/HgaKt40zR1HGs6Ol4oWjpeKXo6Hir6OcYULRzjCi6OYYUzRxzilaOUUUnx7CikWNc0cdxQ9HFcUnRxHFN0cNxUdHCcVfRwHFdsd8RoNjuiFDsdqQo9jqCFFsdUYqdjjDFRkeeYtvxhMoKnb6ah+AmR6xijyNZsaPaZCtMcLXZ0mJletEywdhGt0TkRlRZZdpsJaqb/G9uehYsM+Fl1rjXWgsfveul91iDpWus1aUqO6rMKR53TgZZYq0uhfi1dEuszaXEj2/x41YvP94Ka7h0hbW5lPkLGltgrS5dMXWM+dYF0nhrdemSiXuZmVVnuJh0a3Wp2BIRbm0uJWsO3do86b7zG3m0tbpUXxnGcaZ7DP7orcNoLtgW02fi3iFYihekFawW3IfRlrDj0gaHG/DruXep07rrrUYc7DKbYel2qzqqfETNDv52W83xyIHr1VJ6ofeoU05K91o1f7tuZq9UZSz8mKyiKnDCLGfREMWd02d8qlIOPQTCbpTCZKVM6YR1ViOGJ4DMNimZ2FiP3xC1bPrMe18pr7yS9arpM3W191oVVWHWkUp5p3ONlF1cqni1irIoa/AyV4o7pHirUt6uophkfV0pYztJutWIoNtl0qXyxsZ6voqGT5+ZN5Uyu9PkWOd7b1XRYKlIqpTTY0IRYx3eWF+uoqFSs+jEDIqZfzCTvRFVNDF4UimzOwN/4e831nmb8LyxN8xsrBOrKMS9/4mF77fiv7jmAAA=); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat; }
.pz-in:target .pz-art { transform: scale(1.35); opacity: 0; }
.pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: #dd1d1d; color: #ffffff; font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s; }
.pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere; }
:target > .pz-win { transform: translate(-50%, -50%) scale(1); }
.pz-set { gap: 10px; padding: 8px 0 20px; }
.pz-card:nth-child(1), .pz-card:nth-child(5) { width: 44px; height: 44px; margin-top: 46px; }
.pz-card:nth-child(3) { width: 82px; height: 82px; margin-top: -8px; }$seed$,
  $seed${"colors":[{"literal":"#dd1d1d","slot":"primary"},{"literal":"#ffffff","slot":"onPrimary"}],"texts":[{"className":"pz-value","slot":"offerValue"},{"className":"pz-off","slot":"offerSuffix"}],"nextClass":null,"layout":"split","copy":{"heading":"Make a wish","body":"Tap the star you like best","nextLabel":"Pick one for me"},"playMs":1600}$seed$::jsonb, $seed${"html":"<div class=\"pz-set\">\n  <div class=\"pz-card\" data-gros-card=\"0\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-1\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-1\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"1\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-2\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-2\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"2\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-3\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"3\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-4\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-4\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"4\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-5\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-5\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n</div>","css":".gros-root .pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px }\n.gros-root .pz-card { position: relative; flex: none }\n.gros-root .pz-card a { position: absolute; inset: 0; z-index: 2 }\n.gros-root .pz-in { position: absolute; inset: 0; transition: opacity .3s }\n.gros-root .pz-in.gros-on { z-index: 4 }\n.gros-root .pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s }\n.gros-root .pz-card:hover .pz-art { transform: translateY(-5px) }\n.gros-root.gros-revealed .pz-in:not(.gros-on) { opacity: .3 }\n.gros-root .pz-card { width: 62px; height: 62px }\n.gros-root .pz-art { --pz-a: url(data:image/webp;base64,UklGRswDAABXRUJQVlA4TL8DAAAvv8AvEJDktpEgSfz/t6e7OivS4dMuEIGYthXNbhRCCCGGKIYhj08QRgqfI4e2bQYSJMltm4UjPB5lHgGCVXo7/zY0jsYgLx7wPxr0/tn/arV/xO9g6VD/obHOkU+BynHNU4zbOJ7/2Lza9APcmq4Oy1+B0vQzXJmuDuPvYGO6OixPAoXp33BdujqMZ8G2dHVYngbK0mdwVbo6jOfBpnR1WL4JFKXP4Zp0dRjfBVvS1WH5NlCSfgdXpKvD+D7YkK4Oy4lAQfo9XI+uDuNMsB1dHZZTgXL0DFyNrg7jXLAZXR2Wk4Fi9Bxci64O42ywFV0dltOBUvQsXImuDuN8sBFdHZY3AoXoebgOXR3GO8E2dF3YJZRxTwiQSulb0UpJEMLjjBJ3xf30cUcBSIVaWz+vWa1RSYC/+5FRsu9+yr8fZ5+HqI316zRrNL54nnO0ft1mH89nAL90g4fzA2q3rx+xd/AzpndM//T/pT9SX/Q0brCNY5/HLUwXNvza6yd1ZUh+7zfKrpFP45TKCiucs8Z0Y8dPRV/HgaKt40zR1HGs6Ol4oWjpeKXo6Hir6OcYULRzjCi6OYYUzRxzilaOUUUnx7CikWNc0cdxQ9HFcUnRxHFN0cNxUdHCcVfRwHFdsd8RoNjuiFDsdqQo9jqCFFsdUYqdjjDFRkeeYtvxhMoKnb6ah+AmR6xijyNZsaPaZCtMcLXZ0mJletEywdhGt0TkRlRZZdpsJaqb/G9uehYsM+Fl1rjXWgsfveul91iDpWus1aUqO6rMKR53TgZZYq0uhfi1dEuszaXEj2/x41YvP94Ka7h0hbW5lPkLGltgrS5dMXWM+dYF0nhrdemSiXuZmVVnuJh0a3Wp2BIRbm0uJWsO3do86b7zG3m0tbpUXxnGcaZ7DP7orcNoLtgW02fi3iFYihekFawW3IfRlrDj0gaHG/DruXep07rrrUYc7DKbYel2qzqqfETNDv52W83xyIHr1VJ6ofeoU05K91o1f7tuZq9UZSz8mKyiKnDCLGfREMWd02d8qlIOPQTCbpTCZKVM6YR1ViOGJ4DMNimZ2FiP3xC1bPrMe18pr7yS9arpM3W191oVVWHWkUp5p3ONlF1cqni1irIoa/AyV4o7pHirUt6uophkfV0pYztJutWIoNtl0qXyxsZ6voqGT5+ZN5Uyu9PkWOd7b1XRYKlIqpTTY0IRYx3eWF+uoqFSs+jEDIqZfzCTvRFVNDF4UimzOwN/4e831nmb8LyxN8xsrBOrKMS9/4mF77fiv7jmAAA=); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat }\n.gros-root .pz-in.gros-on .pz-art { transform: scale(1.35); opacity: 0 }\n.gros-root .pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: var(--gp-primary, #dd1d1d); color: var(--gp-on-primary, #ffffff); font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s }\n.gros-root .pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere }\n.gros-root .gros-on > .pz-win { transform: translate(-50%, -50%) scale(1) }\n.gros-root .pz-set { gap: 10px; padding: 8px 0 20px }\n.gros-root .pz-card:nth-child(1), .gros-root .pz-card:nth-child(5) { width: 44px; height: 44px; margin-top: 46px }\n.gros-root .pz-card:nth-child(3) { width: 82px; height: 82px; margin-top: -8px }","interaction":{"kind":"reveal","picks":1,"cards":5,"nextClass":null},"boundSlots":["offerValue","offerSuffix"],"layout":"split","copy":{"heading":"Make a wish","body":"Tap the star you like best","nextLabel":"Pick one for me"},"playMs":1600,"detected":{"colors":[{"literal":"#dd1d1d","count":1},{"literal":"#ffffff","count":1}],"classes":["gros-revealed","gros-root","pz-art","pz-card","pz-in","pz-set","pz-value","pz-win","pz-off"]}}$seed$::jsonb, 2, $seed$[{"severity":"note","message":"Hash links became the reviewed card runtime: 5 cards, 1 picks. Links no longer change the page address."}]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0219';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0220', 'lucky-clover', 'Lucky clover',
  'Pick a clover and get lucky.',
  'Game', array['game', 'pick one', 'welcome offer', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0220', 1, $seed$<div class="pz-set">
  <div class="pz-card">
    <a href="#pz-1"></a>
    <div class="pz-in" id="pz-1">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-2"></a>
    <div class="pz-in" id="pz-2">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-3"></a>
    <div class="pz-in" id="pz-3">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-4"></a>
    <div class="pz-in" id="pz-4">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-5"></a>
    <div class="pz-in" id="pz-5">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-6"></a>
    <div class="pz-in" id="pz-6">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
</div>$seed$, $seed$.pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px; }
.pz-card { position: relative; flex: none; }
.pz-card a { position: absolute; inset: 0; z-index: 2; }
.pz-in { position: absolute; inset: 0; transition: opacity .3s; }
.pz-in:target { z-index: 4; }
.pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s; }
.pz-card:hover .pz-art { transform: translateY(-5px); }
.gros-root.gros-revealed .pz-in:not(:target) { opacity: .3; }
.pz-card { width: 76px; height: 80px; }
.pz-art { --pz-a: url(data:image/webp;base64,UklGRkgDAABXRUJQVlA4TDwDAAAvv8AvEJAYSZIiSa6/2Ec7s1MVC/cQISeSJEGSGkCxKBZNpzC02Wgt3N1/642jmCSOJpFCQJIkOW5TLXtMbKJPAAaDeYDxf2lJ5cfVrh8lT75UV4mP8E1M6jaKGN9EvqQC6TJ+Fpk/YxJ+FruyBmEzbop/LFRH3soWLaWEQ7K/Y+OQSIagGAf17U+Fg2KVgYPDYvNLD8ZhOXU/AAnDEAS0fSycknX+vQIw+RyeEN452Nz/rR5OSimclCe2o3EWIpyV3l6GATKX27uQZiRGaPX878zA2Yw3A2/3c/yjmoJaXRNfoaeg90JToDcG9pdddxh6Cnov7hTcxVvWKah9vlVNH9KuUmNQ7tf/xFFyfolzY6l4L+68iHRGF5gawHQA6LE7QaGBHQBazCz1sAd4EwstxibA1sQl+oUkLOYdXEvAR2Ekm6ZTyXNZ4pMVhJ2AxBRsbAX2mLK9sJyyOt8L3CF2AMuND5uBb4RzYDc0wre6Gwx4VNtR1+NnO/aAUWewelC9Hd3/K7/Yz+PvJng3LB//vG+o3ai9pyMpJyom74XNjOPl9Z4Peyv2qMDMlbVqltP4wGDOad3/Pce7joXl3cI4LeDa9/Ssga57oegSPO8SSAnDyIAv5AE8DG/iO637v+exJg9goAcwb/avWx7AurF/3d6/b3oG/Mbb/QbPv9/Yz9vfb2w//m5yO/1+4/5z8/64hfy4kf64nfy4qf64tfy4wfy4zfy42fy45fy48fy4/fx7E/X3VurvDS24t+VoItJT721F35vrv7f4vN0bpXvRf+/7BeJ5y9vgjsmb0Z+3pD9vTH7env68Sf15q/LzhvXnbcvPm9eftzA/b2R+3s78vKn5eWvz8wbn523Oz5udnrccbBbnjZ/xrQt8svapvP08xlcQsU03izHHOFsjtrksirH3Np4ZP+Bd9Viyy1LFKOQP7OUPbOUbwfnGzTey3+gHY6x844l84+YbNpNNfhc/A0LbW3zlLOuXv6DiAel692vAYUX+gO7Nw5/6LtD1PijArp/9wWZ+Ecv6AUEi2QtYvwUh1C8g5a31l5E8/ddjWDfdmO2zj9WMoKtW70En7iSNagmLmMkSxp9aMgA=); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat; }
.pz-in:target .pz-art { transform: scale(1.35); opacity: 0; }
.pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: #dd1d1d; color: #ffffff; font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s; }
.pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere; }
:target > .pz-win { transform: translate(-50%, -50%) scale(1); }
.pz-set { max-width: 290px; margin: 0 auto; gap: 10px 16px; }$seed$,
  $seed${"colors":[{"literal":"#dd1d1d","slot":"primary"},{"literal":"#ffffff","slot":"onPrimary"}],"texts":[{"className":"pz-value","slot":"offerValue"},{"className":"pz-off","slot":"offerSuffix"}],"nextClass":null,"layout":"split","copy":{"heading":"Feeling lucky?","body":"Every clover here has four leaves","nextLabel":"Pick one for me"},"playMs":1600}$seed$::jsonb, $seed${"html":"<div class=\"pz-set\">\n  <div class=\"pz-card\" data-gros-card=\"0\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-1\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-1\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"1\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-2\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-2\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"2\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-3\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"3\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-4\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-4\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"4\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-5\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-5\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"5\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-6\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-6\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n</div>","css":".gros-root .pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px }\n.gros-root .pz-card { position: relative; flex: none }\n.gros-root .pz-card a { position: absolute; inset: 0; z-index: 2 }\n.gros-root .pz-in { position: absolute; inset: 0; transition: opacity .3s }\n.gros-root .pz-in.gros-on { z-index: 4 }\n.gros-root .pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s }\n.gros-root .pz-card:hover .pz-art { transform: translateY(-5px) }\n.gros-root.gros-revealed .pz-in:not(.gros-on) { opacity: .3 }\n.gros-root .pz-card { width: 76px; height: 80px }\n.gros-root .pz-art { --pz-a: url(data:image/webp;base64,UklGRkgDAABXRUJQVlA4TDwDAAAvv8AvEJAYSZIiSa6/2Ec7s1MVC/cQISeSJEGSGkCxKBZNpzC02Wgt3N1/642jmCSOJpFCQJIkOW5TLXtMbKJPAAaDeYDxf2lJ5cfVrh8lT75UV4mP8E1M6jaKGN9EvqQC6TJ+Fpk/YxJ+FruyBmEzbop/LFRH3soWLaWEQ7K/Y+OQSIagGAf17U+Fg2KVgYPDYvNLD8ZhOXU/AAnDEAS0fSycknX+vQIw+RyeEN452Nz/rR5OSimclCe2o3EWIpyV3l6GATKX27uQZiRGaPX878zA2Yw3A2/3c/yjmoJaXRNfoaeg90JToDcG9pdddxh6Cnov7hTcxVvWKah9vlVNH9KuUmNQ7tf/xFFyfolzY6l4L+68iHRGF5gawHQA6LE7QaGBHQBazCz1sAd4EwstxibA1sQl+oUkLOYdXEvAR2Ekm6ZTyXNZ4pMVhJ2AxBRsbAX2mLK9sJyyOt8L3CF2AMuND5uBb4RzYDc0wre6Gwx4VNtR1+NnO/aAUWewelC9Hd3/K7/Yz+PvJng3LB//vG+o3ai9pyMpJyom74XNjOPl9Z4Peyv2qMDMlbVqltP4wGDOad3/Pce7joXl3cI4LeDa9/Ssga57oegSPO8SSAnDyIAv5AE8DG/iO637v+exJg9goAcwb/avWx7AurF/3d6/b3oG/Mbb/QbPv9/Yz9vfb2w//m5yO/1+4/5z8/64hfy4kf64nfy4qf64tfy4wfy4zfy42fy45fy48fy4/fx7E/X3VurvDS24t+VoItJT721F35vrv7f4vN0bpXvRf+/7BeJ5y9vgjsmb0Z+3pD9vTH7env68Sf15q/LzhvXnbcvPm9eftzA/b2R+3s78vKn5eWvz8wbn523Oz5udnrccbBbnjZ/xrQt8svapvP08xlcQsU03izHHOFsjtrksirH3Np4ZP+Bd9Viyy1LFKOQP7OUPbOUbwfnGzTey3+gHY6x844l84+YbNpNNfhc/A0LbW3zlLOuXv6DiAel692vAYUX+gO7Nw5/6LtD1PijArp/9wWZ+Ecv6AUEi2QtYvwUh1C8g5a31l5E8/ddjWDfdmO2zj9WMoKtW70En7iSNagmLmMkSxp9aMgA=); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat }\n.gros-root .pz-in.gros-on .pz-art { transform: scale(1.35); opacity: 0 }\n.gros-root .pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: var(--gp-primary, #dd1d1d); color: var(--gp-on-primary, #ffffff); font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s }\n.gros-root .pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere }\n.gros-root .gros-on > .pz-win { transform: translate(-50%, -50%) scale(1) }\n.gros-root .pz-set { max-width: 290px; margin: 0 auto; gap: 10px 16px }","interaction":{"kind":"reveal","picks":1,"cards":6,"nextClass":null},"boundSlots":["offerValue","offerSuffix"],"layout":"split","copy":{"heading":"Feeling lucky?","body":"Every clover here has four leaves","nextLabel":"Pick one for me"},"playMs":1600,"detected":{"colors":[{"literal":"#dd1d1d","count":1},{"literal":"#ffffff","count":1}],"classes":["gros-revealed","gros-root","pz-art","pz-card","pz-in","pz-set","pz-value","pz-win","pz-off"]}}$seed$::jsonb, 2, $seed$[{"severity":"note","message":"Hash links became the reviewed card runtime: 6 cards, 1 picks. Links no longer change the page address."}]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0220';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0221', 'golden-ticket', 'Golden ticket',
  'Unwrap a bar and find the ticket. Fun for food and gifts.',
  'Game', array['game', 'pick one', 'welcome offer', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0221', 1, $seed$<div class="pz-set">
  <div class="pz-card">
    <a href="#pz-1"></a>
    <div class="pz-in" id="pz-1">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-2"></a>
    <div class="pz-in" id="pz-2">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-3"></a>
    <div class="pz-in" id="pz-3">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-4"></a>
    <div class="pz-in" id="pz-4">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
</div>$seed$, $seed$.pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px; }
.pz-card { position: relative; flex: none; }
.pz-card a { position: absolute; inset: 0; z-index: 2; }
.pz-in { position: absolute; inset: 0; transition: opacity .3s; }
.pz-in:target { z-index: 4; }
.pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s; }
.pz-card:hover .pz-art { transform: translateY(-5px); }
.gros-root.gros-revealed .pz-in:not(:target) { opacity: .3; }
.pz-card { width: 70px; height: 122px; }
.pz-art { --pz-a: url(data:image/webp;base64,UklGRqYBAABXRUJQVlA4TJkBAAAvv8AvEIDYSJIiKfy3u+5hpuoZItzUths2oiAOQiQkf+uoVQQMRCjMQxS0Jan+BJDfFhkobbC20QpYN+Z4sL5VrBg3ONHwWmBxpIVS3OLxgkRxHFpeiRncgYY2cnAJOoWYZ4uH9QHcgtBHrVF99Brdx6wxfXAN/k1IHM8TF8f3IjN/LhDH88TF8b3OF0nglf/++4UQ5/7779PEukperly7TAMjBRnoVVZSUpJKO8nDSVHuGWQ5qcrtHknKyjmatqF6DZCHDPyuBvaAwBhLE1V4vaKJ2S0uyQoLqkTcLSoxrMiS2iITdIAkt4gkOogk/n4hjn6bkKN/phBHv03u/ZuFTNABktyiEuvAktriJqIaKJLdLZYlqu5TNDG7BSERwkBeDYw8BByj6YOaVK9B2cbBOZZ34bgHPbwJ9yxCK2kL6uBLLkDUwBow0DgL0bpK+l0tlWvxhVc0/3+UWWP66DW6j1qj+sAa6MM8WzysD3G2OKQwM0sMbUS4Z4flpDPYFRZIa242GE56U8fTzzqUVGegtOlltAJGflsEAA==); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat; }
.pz-in:target .pz-art { transform: translateY(-28px) rotate(-7deg); }
.pz-in:target > .pz-win { top: 72%; }
.pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: #dd1d1d; color: #ffffff; font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s; }
.pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere; }
:target > .pz-win { transform: translate(-50%, -50%) scale(1); }
.pz-art { -webkit-mask-size: auto 100%; mask-size: auto 100%; }$seed$,
  $seed${"colors":[{"literal":"#dd1d1d","slot":"primary"},{"literal":"#ffffff","slot":"onPrimary"}],"texts":[{"className":"pz-value","slot":"offerValue"},{"className":"pz-off","slot":"offerSuffix"}],"nextClass":null,"layout":"split","copy":{"heading":"Find your ticket","body":"Every bar here hides one","nextLabel":"Unwrap one for me"},"playMs":1600}$seed$::jsonb, $seed${"html":"<div class=\"pz-set\">\n  <div class=\"pz-card\" data-gros-card=\"0\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-1\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-1\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"1\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-2\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-2\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"2\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-3\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"3\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-4\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-4\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n</div>","css":".gros-root .pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px }\n.gros-root .pz-card { position: relative; flex: none }\n.gros-root .pz-card a { position: absolute; inset: 0; z-index: 2 }\n.gros-root .pz-in { position: absolute; inset: 0; transition: opacity .3s }\n.gros-root .pz-in.gros-on { z-index: 4 }\n.gros-root .pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s }\n.gros-root .pz-card:hover .pz-art { transform: translateY(-5px) }\n.gros-root.gros-revealed .pz-in:not(.gros-on) { opacity: .3 }\n.gros-root .pz-card { width: 70px; height: 122px }\n.gros-root .pz-art { --pz-a: url(data:image/webp;base64,UklGRqYBAABXRUJQVlA4TJkBAAAvv8AvEIDYSJIiKfy3u+5hpuoZItzUths2oiAOQiQkf+uoVQQMRCjMQxS0Jan+BJDfFhkobbC20QpYN+Z4sL5VrBg3ONHwWmBxpIVS3OLxgkRxHFpeiRncgYY2cnAJOoWYZ4uH9QHcgtBHrVF99Brdx6wxfXAN/k1IHM8TF8f3IjN/LhDH88TF8b3OF0nglf/++4UQ5/7779PEukperly7TAMjBRnoVVZSUpJKO8nDSVHuGWQ5qcrtHknKyjmatqF6DZCHDPyuBvaAwBhLE1V4vaKJ2S0uyQoLqkTcLSoxrMiS2iITdIAkt4gkOogk/n4hjn6bkKN/phBHv03u/ZuFTNABktyiEuvAktriJqIaKJLdLZYlqu5TNDG7BSERwkBeDYw8BByj6YOaVK9B2cbBOZZ34bgHPbwJ9yxCK2kL6uBLLkDUwBow0DgL0bpK+l0tlWvxhVc0/3+UWWP66DW6j1qj+sAa6MM8WzysD3G2OKQwM0sMbUS4Z4flpDPYFRZIa242GE56U8fTzzqUVGegtOlltAJGflsEAA==); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat }\n.gros-root .pz-in.gros-on .pz-art { transform: translateY(-28px) rotate(-7deg) }\n.gros-root .pz-in.gros-on > .pz-win { top: 72% }\n.gros-root .pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: var(--gp-primary, #dd1d1d); color: var(--gp-on-primary, #ffffff); font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s }\n.gros-root .pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere }\n.gros-root .gros-on > .pz-win { transform: translate(-50%, -50%) scale(1) }\n.gros-root .pz-art { -webkit-mask-size: auto 100%; mask-size: auto 100% }","interaction":{"kind":"reveal","picks":1,"cards":4,"nextClass":null},"boundSlots":["offerValue","offerSuffix"],"layout":"split","copy":{"heading":"Find your ticket","body":"Every bar here hides one","nextLabel":"Unwrap one for me"},"playMs":1600,"detected":{"colors":[{"literal":"#dd1d1d","count":1},{"literal":"#ffffff","count":1}],"classes":["gros-revealed","gros-root","pz-art","pz-card","pz-in","pz-set","pz-value","pz-win","pz-off"]}}$seed$::jsonb, 2, $seed$[{"severity":"note","message":"Hash links became the reviewed card runtime: 4 cards, 1 picks. Links no longer change the page address."}]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0221';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0222', 'lift-a-cup', 'Lift a cup',
  'The old cup trick, with a kinder ending.',
  'Game', array['game', 'pick one', 'welcome offer', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0222', 1, $seed$<div class="pz-set">
  <div class="pz-card">
    <a href="#pz-1"></a>
    <div class="pz-in" id="pz-1">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-2"></a>
    <div class="pz-in" id="pz-2">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-3"></a>
    <div class="pz-in" id="pz-3">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
</div>$seed$, $seed$.pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px; }
.pz-card { position: relative; flex: none; }
.pz-card a { position: absolute; inset: 0; z-index: 2; }
.pz-in { position: absolute; inset: 0; transition: opacity .3s; }
.pz-in:target { z-index: 4; }
.pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s; }
.pz-card:hover .pz-art { transform: translateY(-5px); }
.gros-root.gros-revealed .pz-in:not(:target) { opacity: .3; }
.pz-card { width: 96px; height: 96px; }
.pz-art { --pz-a: url(data:image/webp;base64,UklGRoQCAABXRUJQVlA4THcCAAAvv8AvEH8QEWrbSFKDF60uYngM4sJgP9GvLwMJxW3bRq7RX7z/wrkzQUT/JwCbFkZyrNHpkAV1xVbiHAGds2JHGQHmAv5LhTrkRgCkSE7/9LwYZ3xVT5UC6MlgMxC6FAIzs857UyyfpQRU7wszeAhAzOj2dPftCqsiYgLg/+U0owp/GOhAdfxigHUh9JCiK1nIuqoF1MUDjEA3BX2dMoj6WBv2j6It6cvaqj7UxoOLQDsFbdvVQdTG+rBvFH1JW9ZXtaE+HlgE+ino6gxA1MUWsF8UC0lXtlB1oQUeVAQWKWjqTEDUxDawTxQbSVO2UTWhDR5QBDYp6OmMQNTDVrA/FCtJT7ZS9Ux9tjAajT7r6f1kJ2jZbmeBlik7i7VM21mmZc7OGi3v7KzTgmfNfFSzx8x9NWCWlRDYpfBDRWcI4hcVbAmhFxRLaV5FtlRBJVriQURgmYKGzhREDWwL+0CxlTRkW1UD2uIBRGCbQrvOGMR2bA3HX7GW2mVrtR1a48FDYJ1Cq+3mILZiezjuir3UKturrdAeDxwC+xTadA5AbMMe4HgrHqQ22YPaBj3gQUPgIYUWnQsQW7APOM6KD6lF9qG2QB94wBD4SEGucwKiHHuB46t4keSyF1UOveDBQsELCj+EupEXEL8I8Q43FoMUuIlSxY80L5T9qA+E0A+GYULBDwo/RDq44AbELyIM+/1AEHJUqHiS5kWyJxVE0RMeJKvAU5rwTtaZINGzf0rMuvJqQuLVd09mQdSV5zLfPJmWeeTJHZkTP/14FWWmP/sxBcI7Fnrx6qIUbJ5wYgvIv/npwasj0PLWzbUlmZp58fAqtL0B/9wEAA==); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat; }
.pz-in:target .pz-art { transform: translateY(-28px) rotate(-7deg); }
.pz-in:target > .pz-win { top: 72%; }
.pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: #dd1d1d; color: #ffffff; font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s; }
.pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere; }
:target > .pz-win { transform: translate(-50%, -50%) scale(1); }$seed$,
  $seed${"colors":[{"literal":"#dd1d1d","slot":"primary"},{"literal":"#ffffff","slot":"onPrimary"}],"texts":[{"className":"pz-value","slot":"offerValue"},{"className":"pz-off","slot":"offerSuffix"}],"nextClass":null,"layout":"split","copy":{"heading":"Lift a cup","body":"There is something under each","nextLabel":"Lift one for me"},"playMs":1600}$seed$::jsonb, $seed${"html":"<div class=\"pz-set\">\n  <div class=\"pz-card\" data-gros-card=\"0\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-1\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-1\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"1\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-2\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-2\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"2\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-3\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n</div>","css":".gros-root .pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px }\n.gros-root .pz-card { position: relative; flex: none }\n.gros-root .pz-card a { position: absolute; inset: 0; z-index: 2 }\n.gros-root .pz-in { position: absolute; inset: 0; transition: opacity .3s }\n.gros-root .pz-in.gros-on { z-index: 4 }\n.gros-root .pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s }\n.gros-root .pz-card:hover .pz-art { transform: translateY(-5px) }\n.gros-root.gros-revealed .pz-in:not(.gros-on) { opacity: .3 }\n.gros-root .pz-card { width: 96px; height: 96px }\n.gros-root .pz-art { --pz-a: url(data:image/webp;base64,UklGRoQCAABXRUJQVlA4THcCAAAvv8AvEH8QEWrbSFKDF60uYngM4sJgP9GvLwMJxW3bRq7RX7z/wrkzQUT/JwCbFkZyrNHpkAV1xVbiHAGds2JHGQHmAv5LhTrkRgCkSE7/9LwYZ3xVT5UC6MlgMxC6FAIzs857UyyfpQRU7wszeAhAzOj2dPftCqsiYgLg/+U0owp/GOhAdfxigHUh9JCiK1nIuqoF1MUDjEA3BX2dMoj6WBv2j6It6cvaqj7UxoOLQDsFbdvVQdTG+rBvFH1JW9ZXtaE+HlgE+ino6gxA1MUWsF8UC0lXtlB1oQUeVAQWKWjqTEDUxDawTxQbSVO2UTWhDR5QBDYp6OmMQNTDVrA/FCtJT7ZS9Ux9tjAajT7r6f1kJ2jZbmeBlik7i7VM21mmZc7OGi3v7KzTgmfNfFSzx8x9NWCWlRDYpfBDRWcI4hcVbAmhFxRLaV5FtlRBJVriQURgmYKGzhREDWwL+0CxlTRkW1UD2uIBRGCbQrvOGMR2bA3HX7GW2mVrtR1a48FDYJ1Cq+3mILZiezjuir3UKturrdAeDxwC+xTadA5AbMMe4HgrHqQ22YPaBj3gQUPgIYUWnQsQW7APOM6KD6lF9qG2QB94wBD4SEGucwKiHHuB46t4keSyF1UOveDBQsELCj+EupEXEL8I8Q43FoMUuIlSxY80L5T9qA+E0A+GYULBDwo/RDq44AbELyIM+/1AEHJUqHiS5kWyJxVE0RMeJKvAU5rwTtaZINGzf0rMuvJqQuLVd09mQdSV5zLfPJmWeeTJHZkTP/14FWWmP/sxBcI7Fnrx6qIUbJ5wYgvIv/npwasj0PLWzbUlmZp58fAqtL0B/9wEAA==); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat }\n.gros-root .pz-in.gros-on .pz-art { transform: translateY(-28px) rotate(-7deg) }\n.gros-root .pz-in.gros-on > .pz-win { top: 72% }\n.gros-root .pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: var(--gp-primary, #dd1d1d); color: var(--gp-on-primary, #ffffff); font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s }\n.gros-root .pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere }\n.gros-root .gros-on > .pz-win { transform: translate(-50%, -50%) scale(1) }","interaction":{"kind":"reveal","picks":1,"cards":3,"nextClass":null},"boundSlots":["offerValue","offerSuffix"],"layout":"split","copy":{"heading":"Lift a cup","body":"There is something under each","nextLabel":"Lift one for me"},"playMs":1600,"detected":{"colors":[{"literal":"#dd1d1d","count":1},{"literal":"#ffffff","count":1}],"classes":["gros-revealed","gros-root","pz-art","pz-card","pz-in","pz-set","pz-value","pz-win","pz-off"]}}$seed$::jsonb, 2, $seed$[{"severity":"note","message":"Hash links became the reviewed card runtime: 3 cards, 1 picks. Links no longer change the page address."}]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0222';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0223', 'treasure-map', 'Treasure map',
  'X marks the spot. For travel, outdoor and kids’ stores.',
  'Game', array['game', 'pick one', 'welcome offer', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0223', 1, $seed$<div class="pz-set">
  <div class="pz-card">
    <a href="#pz-1"></a>
    <div class="pz-in" id="pz-1">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-2"></a>
    <div class="pz-in" id="pz-2">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-3"></a>
    <div class="pz-in" id="pz-3">
      <span class="pz-art"></span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
</div>$seed$, $seed$.pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px; }
.pz-card { position: relative; flex: none; }
.pz-card a { position: absolute; inset: 0; z-index: 2; }
.pz-in { position: absolute; inset: 0; transition: opacity .3s; }
.pz-in:target { z-index: 4; }
.pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s; }
.pz-card:hover .pz-art { transform: translateY(-5px); }
.gros-root.gros-revealed .pz-in:not(:target) { opacity: .3; }
.pz-card { width: 52px; height: 52px; }
.pz-art { --pz-a: url(data:image/webp;base64,UklGRqYCAABXRUJQVlA4TJkCAAAvv8AvEH8QEYojSUqj54e+HXKBgFQJsb0/nBGvQ4qsbc+edEAikb/OKuKJRzH43psKSBRx4DrY7IGJzxLYQVDp5aZ+3/Nc9/3JzET0H4IjSY6iwgScGWGH0dD9gbnzZocn73Z2Xl8Lvs1v9c/hRTn+2/xN/x1uluO+za80cLhSjvc2zw6H8n6hHOtt/qTBw1U6nzV4WCnm8uFwfizDHg3n/XwtLzVyWGOzNXabL9WyJ43hU7pXy9FYdJ3MJ41ls5T7Gs32EpfVE40eLlayIY3DCvxiVxV86kYl+6rgU+uVHKiETb2p5FAlbOp9JWeq4VI/a6nBCIefPGZHePDZb0tYDlXFo97XBqqCCA20rzIWtV6bl8ogMvPShuoQMvPqfdVxqIu1z7UGBjcbn8vw5PFJ5dzrrCvQ2W/1pJ5L1XVRA0RiXTT3vQPtCv84r8GjbC82XifoILOj9usQvqn4g+AA1gKsB1QTqC5AbYD6wDSC6QTSCqQXRDOIbgDtAPppG0DbBJpG4JBeM/TWHhl0Tfh16/c0DmkM8vDy4DqgdQDrgdUDqgtSF6A+OH1gOqF0AumF0QuiG0I3gH76+mmbQNcEjPJfW9S+ucm42rqef2UCfxI/UIg9ImwSYZcA2wTYxy6AXQKzCGYZrEJYpTCKYZTDJohNEpMoJlkswlikMYhj0ED+vtwE9hXz90UnsK8bvy+dYZMImyTYJsA2fgHsArhFMIvgFcIqhFMMoxg+QWyCuEQxyTKBupr8uqD8uqb8uqwJ1JXl18Xl1/Xl1yXm11Xm14Xm17Xm1+VG1RVPoC56mnXd+XXp+XX1+X0B+X0N+X0Z+X0l+X0x8X09+X1J+X1V+X1h8X1t+X158X2F8X2R8X2d+X2p58wOcwA=); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat; }
.pz-in:target .pz-art { transform: scale(1.35); opacity: 0; }
.pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: #dd1d1d; color: #ffffff; font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s; }
.pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere; }
:target > .pz-win { transform: translate(-50%, -50%) scale(1); }
.pz-set { width: 310px; max-width: 100%; height: 160px; margin: 0 auto; gap: 48px; border-radius: 16px; border: 3px solid var(--gp-accent); background: radial-gradient(ellipse at 20% 90%, color-mix(in srgb, var(--gp-accent) 24%, transparent) 0 42px, transparent 43px), radial-gradient(ellipse at 86% 14%, color-mix(in srgb, var(--gp-accent) 24%, transparent) 0 50px, transparent 51px), color-mix(in srgb, var(--gp-accent) 8%, transparent); }
.pz-card:nth-child(1) { margin-top: -54px; }
.pz-card:nth-child(2) { margin-top: 50px; }
.pz-card:nth-child(3) { margin-top: -10px; }
.pz-card:not(:last-child)::after { content: ""; position: absolute; left: 58px; top: 26px; width: 34px; border-top: 4px dotted var(--gp-accent); }$seed$,
  $seed${"colors":[{"literal":"#dd1d1d","slot":"primary"},{"literal":"#ffffff","slot":"onPrimary"}],"texts":[{"className":"pz-value","slot":"offerValue"},{"className":"pz-off","slot":"offerSuffix"}],"nextClass":null,"layout":"split","copy":{"heading":"Dig for treasure","body":"Pick an X and start digging","nextLabel":"Dig for me"},"playMs":1600}$seed$::jsonb, $seed${"html":"<div class=\"pz-set\">\n  <div class=\"pz-card\" data-gros-card=\"0\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-1\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-1\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"1\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-2\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-2\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"2\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-3\">\n      <span class=\"pz-art\"></span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n</div>","css":".gros-root .pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px }\n.gros-root .pz-card { position: relative; flex: none }\n.gros-root .pz-card a { position: absolute; inset: 0; z-index: 2 }\n.gros-root .pz-in { position: absolute; inset: 0; transition: opacity .3s }\n.gros-root .pz-in.gros-on { z-index: 4 }\n.gros-root .pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s }\n.gros-root .pz-card:hover .pz-art { transform: translateY(-5px) }\n.gros-root.gros-revealed .pz-in:not(.gros-on) { opacity: .3 }\n.gros-root .pz-card { width: 52px; height: 52px }\n.gros-root .pz-art { --pz-a: url(data:image/webp;base64,UklGRqYCAABXRUJQVlA4TJkCAAAvv8AvEH8QEYojSUqj54e+HXKBgFQJsb0/nBGvQ4qsbc+edEAikb/OKuKJRzH43psKSBRx4DrY7IGJzxLYQVDp5aZ+3/Nc9/3JzET0H4IjSY6iwgScGWGH0dD9gbnzZocn73Z2Xl8Lvs1v9c/hRTn+2/xN/x1uluO+za80cLhSjvc2zw6H8n6hHOtt/qTBw1U6nzV4WCnm8uFwfizDHg3n/XwtLzVyWGOzNXabL9WyJ43hU7pXy9FYdJ3MJ41ls5T7Gs32EpfVE40eLlayIY3DCvxiVxV86kYl+6rgU+uVHKiETb2p5FAlbOp9JWeq4VI/a6nBCIefPGZHePDZb0tYDlXFo97XBqqCCA20rzIWtV6bl8ogMvPShuoQMvPqfdVxqIu1z7UGBjcbn8vw5PFJ5dzrrCvQ2W/1pJ5L1XVRA0RiXTT3vQPtCv84r8GjbC82XifoILOj9usQvqn4g+AA1gKsB1QTqC5AbYD6wDSC6QTSCqQXRDOIbgDtAPppG0DbBJpG4JBeM/TWHhl0Tfh16/c0DmkM8vDy4DqgdQDrgdUDqgtSF6A+OH1gOqF0AumF0QuiG0I3gH76+mmbQNcEjPJfW9S+ucm42rqef2UCfxI/UIg9ImwSYZcA2wTYxy6AXQKzCGYZrEJYpTCKYZTDJohNEpMoJlkswlikMYhj0ED+vtwE9hXz90UnsK8bvy+dYZMImyTYJsA2fgHsArhFMIvgFcIqhFMMoxg+QWyCuEQxyTKBupr8uqD8uqb8uqwJ1JXl18Xl1/Xl1yXm11Xm14Xm17Xm1+VG1RVPoC56mnXd+XXp+XX1+X0B+X0N+X0Z+X0l+X0x8X09+X1J+X1V+X1h8X1t+X158X2F8X2R8X2d+X2p58wOcwA=); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat }\n.gros-root .pz-in.gros-on .pz-art { transform: scale(1.35); opacity: 0 }\n.gros-root .pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: var(--gp-primary, #dd1d1d); color: var(--gp-on-primary, #ffffff); font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s }\n.gros-root .pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere }\n.gros-root .gros-on > .pz-win { transform: translate(-50%, -50%) scale(1) }\n.gros-root .pz-set { width: 310px; max-width: 100%; height: 160px; margin: 0 auto; gap: 48px; border-radius: 16px; border: 3px solid var(--gp-accent); background: radial-gradient(ellipse at 20% 90%, color-mix(in srgb, var(--gp-accent) 24%, transparent) 0 42px, transparent 43px), radial-gradient(ellipse at 86% 14%, color-mix(in srgb, var(--gp-accent) 24%, transparent) 0 50px, transparent 51px), color-mix(in srgb, var(--gp-accent) 8%, transparent) }\n.gros-root .pz-card:nth-child(1) { margin-top: -54px }\n.gros-root .pz-card:nth-child(2) { margin-top: 50px }\n.gros-root .pz-card:nth-child(3) { margin-top: -10px }\n.gros-root .pz-card:not(:last-child)::after { content: \"\"; position: absolute; left: 58px; top: 26px; width: 34px; border-top: 4px dotted var(--gp-accent) }","interaction":{"kind":"reveal","picks":1,"cards":3,"nextClass":null},"boundSlots":["offerValue","offerSuffix"],"layout":"split","copy":{"heading":"Dig for treasure","body":"Pick an X and start digging","nextLabel":"Dig for me"},"playMs":1600,"detected":{"colors":[{"literal":"#dd1d1d","count":1},{"literal":"#ffffff","count":1}],"classes":["gros-revealed","gros-root","pz-art","pz-card","pz-in","pz-set","pz-value","pz-win","pz-off"]}}$seed$::jsonb, 2, $seed$[{"severity":"note","message":"Hash links became the reviewed card runtime: 3 cards, 1 picks. Links no longer change the page address."}]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0223';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0224', 'lucky-number', 'Lucky number',
  'Everyone has one. They tap it without thinking.',
  'Game', array['game', 'pick one', 'welcome offer', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0224', 1, $seed$<div class="pz-set">
  <div class="pz-card">
    <a href="#pz-1"></a>
    <div class="pz-in" id="pz-1">
      <span class="pz-art"></span><span class="pz-label">1</span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-2"></a>
    <div class="pz-in" id="pz-2">
      <span class="pz-art"></span><span class="pz-label">2</span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-3"></a>
    <div class="pz-in" id="pz-3">
      <span class="pz-art"></span><span class="pz-label">3</span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-4"></a>
    <div class="pz-in" id="pz-4">
      <span class="pz-art"></span><span class="pz-label">4</span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-5"></a>
    <div class="pz-in" id="pz-5">
      <span class="pz-art"></span><span class="pz-label">5</span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-6"></a>
    <div class="pz-in" id="pz-6">
      <span class="pz-art"></span><span class="pz-label">6</span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-7"></a>
    <div class="pz-in" id="pz-7">
      <span class="pz-art"></span><span class="pz-label">7</span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-8"></a>
    <div class="pz-in" id="pz-8">
      <span class="pz-art"></span><span class="pz-label">8</span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
  <div class="pz-card">
    <a href="#pz-9"></a>
    <div class="pz-in" id="pz-9">
      <span class="pz-art"></span><span class="pz-label">9</span>
      <span class="pz-win"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span>
    </div>
  </div>
</div>$seed$, $seed$.pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px; }
.pz-card { position: relative; flex: none; }
.pz-card a { position: absolute; inset: 0; z-index: 2; }
.pz-in { position: absolute; inset: 0; transition: opacity .3s; }
.pz-in:target { z-index: 4; }
.pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s; }
.pz-card:hover .pz-art { transform: translateY(-5px); }
.gros-root.gros-revealed .pz-in:not(:target) { opacity: .3; }
.pz-card { width: 50px; height: 50px; }
.pz-art { --pz-a: url(data:image/webp;base64,UklGRswDAABXRUJQVlA4TL8DAAAvv8AvEJDktpEgSfz/t6e7OivS4dMuEIGYthXNbhRCCCGGKIYhj08QRgqfI4e2bQYSJMltm4UjPB5lHgGCVXo7/zY0jsYgLx7wPxr0/tn/arV/xO9g6VD/obHOkU+BynHNU4zbOJ7/2Lza9APcmq4Oy1+B0vQzXJmuDuPvYGO6OixPAoXp33BdujqMZ8G2dHVYngbK0mdwVbo6jOfBpnR1WL4JFKXP4Zp0dRjfBVvS1WH5NlCSfgdXpKvD+D7YkK4Oy4lAQfo9XI+uDuNMsB1dHZZTgXL0DFyNrg7jXLAZXR2Wk4Fi9Bxci64O42ywFV0dltOBUvQsXImuDuN8sBFdHZY3AoXoebgOXR3GO8E2dF3YJZRxTwiQSulb0UpJEMLjjBJ3xf30cUcBSIVaWz+vWa1RSYC/+5FRsu9+yr8fZ5+HqI316zRrNL54nnO0ft1mH89nAL90g4fzA2q3rx+xd/AzpndM//T/pT9SX/Q0brCNY5/HLUwXNvza6yd1ZUh+7zfKrpFP45TKCiucs8Z0Y8dPRV/HgaKt40zR1HGs6Ol4oWjpeKXo6Hir6OcYULRzjCi6OYYUzRxzilaOUUUnx7CikWNc0cdxQ9HFcUnRxHFN0cNxUdHCcVfRwHFdsd8RoNjuiFDsdqQo9jqCFFsdUYqdjjDFRkeeYtvxhMoKnb6ah+AmR6xijyNZsaPaZCtMcLXZ0mJletEywdhGt0TkRlRZZdpsJaqb/G9uehYsM+Fl1rjXWgsfveul91iDpWus1aUqO6rMKR53TgZZYq0uhfi1dEuszaXEj2/x41YvP94Ka7h0hbW5lPkLGltgrS5dMXWM+dYF0nhrdemSiXuZmVVnuJh0a3Wp2BIRbm0uJWsO3do86b7zG3m0tbpUXxnGcaZ7DP7orcNoLtgW02fi3iFYihekFawW3IfRlrDj0gaHG/DruXep07rrrUYc7DKbYel2qzqqfETNDv52W83xyIHr1VJ6ofeoU05K91o1f7tuZq9UZSz8mKyiKnDCLGfREMWd02d8qlIOPQTCbpTCZKVM6YR1ViOGJ4DMNimZ2FiP3xC1bPrMe18pr7yS9arpM3W191oVVWHWkUp5p3ONlF1cqni1irIoa/AyV4o7pHirUt6uophkfV0pYztJutWIoNtl0qXyxsZ6voqGT5+ZN5Uyu9PkWOd7b1XRYKlIqpTTY0IRYx3eWF+uoqFSs+jEDIqZfzCTvRFVNDF4UimzOwN/4e831nmb8LyxN8xsrBOrKMS9/4mF77fiv7jmAAA=); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat; }
.pz-in:target .pz-art { transform: scale(1.35); opacity: 0; }
.pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: #dd1d1d; color: #ffffff; font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s; }
.pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere; }
:target > .pz-win { transform: translate(-50%, -50%) scale(1); }
.pz-set { width: 296px; max-width: 100%; margin: 0 auto; gap: 10px; }
.pz-art { -webkit-mask: none; mask: none; border-radius: 14px; background: color-mix(in srgb, var(--gp-accent) 12%, transparent); border: 2px solid var(--gp-accent); }
.pz-label { position: absolute; inset: 0; font-size: 24px; font-weight: 800; line-height: 50px; text-align: center; color: var(--gp-accent); }
.pz-in:target .pz-label { opacity: 0; }$seed$,
  $seed${"colors":[{"literal":"#dd1d1d","slot":"primary"},{"literal":"#ffffff","slot":"onPrimary"}],"texts":[{"className":"pz-value","slot":"offerValue"},{"className":"pz-off","slot":"offerSuffix"}],"nextClass":null,"layout":"split","copy":{"heading":"Your lucky number?","body":"Tap it and see what happens","nextLabel":"Pick one for me"},"playMs":1600}$seed$::jsonb, $seed${"html":"<div class=\"pz-set\">\n  <div class=\"pz-card\" data-gros-card=\"0\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-1\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-1\">\n      <span class=\"pz-art\"></span><span class=\"pz-label\">1</span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"1\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-2\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-2\">\n      <span class=\"pz-art\"></span><span class=\"pz-label\">2</span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"2\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-3\">\n      <span class=\"pz-art\"></span><span class=\"pz-label\">3</span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"3\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-4\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-4\">\n      <span class=\"pz-art\"></span><span class=\"pz-label\">4</span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"4\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-5\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-5\">\n      <span class=\"pz-art\"></span><span class=\"pz-label\">5</span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"5\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-6\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-6\">\n      <span class=\"pz-art\"></span><span class=\"pz-label\">6</span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"6\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-7\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-7\">\n      <span class=\"pz-art\"></span><span class=\"pz-label\">7</span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"7\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-8\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-8\">\n      <span class=\"pz-art\"></span><span class=\"pz-label\">8</span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"8\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-9\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-9\">\n      <span class=\"pz-art\"></span><span class=\"pz-label\">9</span>\n      <span class=\"pz-win\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n</div>","css":".gros-root .pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px }\n.gros-root .pz-card { position: relative; flex: none }\n.gros-root .pz-card a { position: absolute; inset: 0; z-index: 2 }\n.gros-root .pz-in { position: absolute; inset: 0; transition: opacity .3s }\n.gros-root .pz-in.gros-on { z-index: 4 }\n.gros-root .pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s }\n.gros-root .pz-card:hover .pz-art { transform: translateY(-5px) }\n.gros-root.gros-revealed .pz-in:not(.gros-on) { opacity: .3 }\n.gros-root .pz-card { width: 50px; height: 50px }\n.gros-root .pz-art { --pz-a: url(data:image/webp;base64,UklGRswDAABXRUJQVlA4TL8DAAAvv8AvEJDktpEgSfz/t6e7OivS4dMuEIGYthXNbhRCCCGGKIYhj08QRgqfI4e2bQYSJMltm4UjPB5lHgGCVXo7/zY0jsYgLx7wPxr0/tn/arV/xO9g6VD/obHOkU+BynHNU4zbOJ7/2Lza9APcmq4Oy1+B0vQzXJmuDuPvYGO6OixPAoXp33BdujqMZ8G2dHVYngbK0mdwVbo6jOfBpnR1WL4JFKXP4Zp0dRjfBVvS1WH5NlCSfgdXpKvD+D7YkK4Oy4lAQfo9XI+uDuNMsB1dHZZTgXL0DFyNrg7jXLAZXR2Wk4Fi9Bxci64O42ywFV0dltOBUvQsXImuDuN8sBFdHZY3AoXoebgOXR3GO8E2dF3YJZRxTwiQSulb0UpJEMLjjBJ3xf30cUcBSIVaWz+vWa1RSYC/+5FRsu9+yr8fZ5+HqI316zRrNL54nnO0ft1mH89nAL90g4fzA2q3rx+xd/AzpndM//T/pT9SX/Q0brCNY5/HLUwXNvza6yd1ZUh+7zfKrpFP45TKCiucs8Z0Y8dPRV/HgaKt40zR1HGs6Ol4oWjpeKXo6Hir6OcYULRzjCi6OYYUzRxzilaOUUUnx7CikWNc0cdxQ9HFcUnRxHFN0cNxUdHCcVfRwHFdsd8RoNjuiFDsdqQo9jqCFFsdUYqdjjDFRkeeYtvxhMoKnb6ah+AmR6xijyNZsaPaZCtMcLXZ0mJletEywdhGt0TkRlRZZdpsJaqb/G9uehYsM+Fl1rjXWgsfveul91iDpWus1aUqO6rMKR53TgZZYq0uhfi1dEuszaXEj2/x41YvP94Ka7h0hbW5lPkLGltgrS5dMXWM+dYF0nhrdemSiXuZmVVnuJh0a3Wp2BIRbm0uJWsO3do86b7zG3m0tbpUXxnGcaZ7DP7orcNoLtgW02fi3iFYihekFawW3IfRlrDj0gaHG/DruXep07rrrUYc7DKbYel2qzqqfETNDv52W83xyIHr1VJ6ofeoU05K91o1f7tuZq9UZSz8mKyiKnDCLGfREMWd02d8qlIOPQTCbpTCZKVM6YR1ViOGJ4DMNimZ2FiP3xC1bPrMe18pr7yS9arpM3W191oVVWHWkUp5p3ONlF1cqni1irIoa/AyV4o7pHirUt6uophkfV0pYztJutWIoNtl0qXyxsZ6voqGT5+ZN5Uyu9PkWOd7b1XRYKlIqpTTY0IRYx3eWF+uoqFSs+jEDIqZfzCTvRFVNDF4UimzOwN/4e831nmb8LyxN8xsrBOrKMS9/4mF77fiv7jmAAA=); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat }\n.gros-root .pz-in.gros-on .pz-art { transform: scale(1.35); opacity: 0 }\n.gros-root .pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: var(--gp-primary, #dd1d1d); color: var(--gp-on-primary, #ffffff); font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s }\n.gros-root .pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere }\n.gros-root .gros-on > .pz-win { transform: translate(-50%, -50%) scale(1) }\n.gros-root .pz-set { width: 296px; max-width: 100%; margin: 0 auto; gap: 10px }\n.gros-root .pz-art { -webkit-mask: none; mask: none; border-radius: 14px; background: color-mix(in srgb, var(--gp-accent) 12%, transparent); border: 2px solid var(--gp-accent) }\n.gros-root .pz-label { position: absolute; inset: 0; font-size: 24px; font-weight: 800; line-height: 50px; text-align: center; color: var(--gp-accent) }\n.gros-root .pz-in.gros-on .pz-label { opacity: 0 }","interaction":{"kind":"reveal","picks":1,"cards":9,"nextClass":null},"boundSlots":["offerValue","offerSuffix"],"layout":"split","copy":{"heading":"Your lucky number?","body":"Tap it and see what happens","nextLabel":"Pick one for me"},"playMs":1600,"detected":{"colors":[{"literal":"#dd1d1d","count":1},{"literal":"#ffffff","count":1}],"classes":["gros-revealed","gros-root","pz-art","pz-card","pz-in","pz-label","pz-set","pz-value","pz-win","pz-off"]}}$seed$::jsonb, 2, $seed$[{"severity":"note","message":"Hash links became the reviewed card runtime: 9 cards, 1 picks. Links no longer change the page address."}]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0224';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0225', 'heads-or-tails', 'Heads or tails',
  'Two coins, one call. The quickest game here.',
  'Game', array['game', 'coin', 'welcome offer', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0225', 1, $seed$<div class="pz-set">
  <div class="pz-card">
    <a href="#pz-1"></a>
    <div class="pz-in" id="pz-1"><span class="pz-coin"><i class="pz-front">Heads</i><i class="pz-back"><span><b class="pz-value">10%</b> <span class="pz-off">Off</span></span></i></span></div>
  </div>
  <div class="pz-card">
    <a href="#pz-2"></a>
    <div class="pz-in" id="pz-2"><span class="pz-coin"><i class="pz-front">Tails</i><i class="pz-back"><span><b class="pz-value">10%</b> <span class="pz-off">Off</span></span></i></span></div>
  </div>
</div>$seed$, $seed$.pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px; }
.pz-card { position: relative; flex: none; }
.pz-card a { position: absolute; inset: 0; z-index: 2; }
.pz-in { position: absolute; inset: 0; transition: opacity .3s; }
.pz-in:target { z-index: 4; }
.pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s; }
.pz-card:hover .pz-art { transform: translateY(-5px); }
.gros-root.gros-revealed .pz-in:not(:target) { opacity: .3; }
.pz-set { gap: 26px; }
.pz-card { width: 126px; height: 126px; perspective: 700px; }
.pz-coin { position: absolute; inset: 0; transform-style: preserve-3d; transition: transform 1.2s cubic-bezier(.3,.7,.2,1); }
.pz-front, .pz-back { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; border-radius: 50%; font-style: normal; font-size: 20px; font-weight: 800; text-align: center; backface-visibility: hidden; -webkit-backface-visibility: hidden; }
.pz-front { border: 6px double var(--gp-accent); background: color-mix(in srgb, var(--gp-accent) 12%, transparent); color: var(--gp-accent); }
.pz-back { background: #dd1d1d; color: #ffffff; font-size: 15px; line-height: 1.1; transform: rotateY(180deg); }
.pz-value { display: block; font-size: 24px; }
.pz-in:target .pz-coin { transform: rotateY(900deg); }$seed$,
  $seed${"colors":[{"literal":"#dd1d1d","slot":"primary"},{"literal":"#ffffff","slot":"onPrimary"}],"texts":[{"className":"pz-value","slot":"offerValue"},{"className":"pz-off","slot":"offerSuffix"}],"nextClass":null,"layout":"split","copy":{"heading":"Heads or tails?","body":"Call it. You win either way","nextLabel":"Flip it for me"},"playMs":2200}$seed$::jsonb, $seed${"html":"<div class=\"pz-set\">\n  <div class=\"pz-card\" data-gros-card=\"0\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-1\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-1\"><span class=\"pz-coin\"><i class=\"pz-front\">Heads</i><i class=\"pz-back\"><span><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span></i></span></div>\n  </div>\n  <div class=\"pz-card\" data-gros-card=\"1\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pz-2\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pz-in\" id=\"t-pz-2\"><span class=\"pz-coin\"><i class=\"pz-front\">Tails</i><i class=\"pz-back\"><span><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span></i></span></div>\n  </div>\n</div>","css":".gros-root .pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px }\n.gros-root .pz-card { position: relative; flex: none }\n.gros-root .pz-card a { position: absolute; inset: 0; z-index: 2 }\n.gros-root .pz-in { position: absolute; inset: 0; transition: opacity .3s }\n.gros-root .pz-in.gros-on { z-index: 4 }\n.gros-root .pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s }\n.gros-root .pz-card:hover .pz-art { transform: translateY(-5px) }\n.gros-root.gros-revealed .pz-in:not(.gros-on) { opacity: .3 }\n.gros-root .pz-set { gap: 26px }\n.gros-root .pz-card { width: 126px; height: 126px; perspective: 700px }\n.gros-root .pz-coin { position: absolute; inset: 0; transform-style: preserve-3d; transition: transform 1.2s cubic-bezier(.3,.7,.2,1) }\n.gros-root .pz-front, .gros-root .pz-back { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; border-radius: 50%; font-style: normal; font-size: 20px; font-weight: 800; text-align: center; backface-visibility: hidden; -webkit-backface-visibility: hidden }\n.gros-root .pz-front { border: 6px double var(--gp-accent); background: color-mix(in srgb, var(--gp-accent) 12%, transparent); color: var(--gp-accent) }\n.gros-root .pz-back { background: var(--gp-primary, #dd1d1d); color: var(--gp-on-primary, #ffffff); font-size: 15px; line-height: 1.1; transform: rotateY(180deg) }\n.gros-root .pz-value { display: block; font-size: 24px }\n.gros-root .pz-in.gros-on .pz-coin { transform: rotateY(900deg) }","interaction":{"kind":"reveal","picks":1,"cards":2,"nextClass":null},"boundSlots":["offerValue","offerSuffix"],"layout":"split","copy":{"heading":"Heads or tails?","body":"Call it. You win either way","nextLabel":"Flip it for me"},"playMs":2200,"detected":{"colors":[{"literal":"#dd1d1d","count":1},{"literal":"#ffffff","count":1}],"classes":["gros-revealed","gros-root","pz-art","pz-back","pz-card","pz-coin","pz-front","pz-in","pz-set","pz-value","pz-off"]}}$seed$::jsonb, 2, $seed$[{"severity":"note","message":"Hash links became the reviewed card runtime: 2 cards, 1 picks. Links no longer change the page address."}]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0225';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0232', 'how-did-you-find-us', 'How did you find us?',
  'Shows which channel really brings your buyers.',
  'Questions', array['questions', 'quiz', 'first-party data', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0232', 1, $seed$<div class="sp-none" aria-hidden="true"></div>$seed$, $seed$.sp-none { display: none; }$seed$,
  $seed${"colors":[],"texts":[],"nextClass":null,"layout":"split","copy":{"heading":"Quick one","body":"It helps us more than you think"},"questions":[{"text":"How did you find us?","options":["Instagram","TikTok","A friend","Google","Other"]}]}$seed$::jsonb, $seed${"html":"<div class=\"sp-none\" aria-hidden=\"true\"></div>","css":".gros-root .sp-none { display: none }","interaction":{"kind":"none"},"boundSlots":[],"layout":"split","copy":{"heading":"Quick one","body":"It helps us more than you think"},"questions":[{"text":"How did you find us?","options":["Instagram","TikTok","A friend","Google","Other"]}],"detected":{"colors":[],"classes":["sp-none"]}}$seed$::jsonb, 2, $seed$[]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0232';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0233', 'what-brings-you-here', 'What brings you here?',
  'Splits browsers, gift buyers and returning shoppers.',
  'Questions', array['questions', 'quiz', 'first-party data', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0233', 1, $seed$<div class="sp-none" aria-hidden="true"></div>$seed$, $seed$.sp-none { display: none; }$seed$,
  $seed${"colors":[],"texts":[],"nextClass":null,"layout":"split","copy":{"heading":"Hello there","body":"One tap, so we send the right things"},"questions":[{"text":"What brings you here today?","options":["Just looking","Buying a gift","Back for more","Saw an ad"]}],"look":"tiles"}$seed$::jsonb, $seed${"html":"<div class=\"sp-none\" aria-hidden=\"true\"></div>","css":".gros-root .sp-none { display: none }","interaction":{"kind":"none"},"boundSlots":[],"layout":"split","copy":{"heading":"Hello there","body":"One tap, so we send the right things"},"look":"tiles","questions":[{"text":"What brings you here today?","options":["Just looking","Buying a gift","Back for more","Saw an ad"]}],"detected":{"colors":[],"classes":["sp-none"]}}$seed$::jsonb, 2, $seed$[]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0233';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0234', 'who-is-it-for', 'Who is it for?',
  'Tells gift buyers from people buying for themselves.',
  'Questions', array['questions', 'quiz', 'first-party data', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0234', 1, $seed$<div class="sp-none" aria-hidden="true"></div>$seed$, $seed$.sp-none { display: none; }$seed$,
  $seed${"colors":[],"texts":[],"nextClass":null,"layout":"split","copy":{"heading":"Finding a gift?","body":"We only send ideas that fit"},"questions":[{"text":"Who are you shopping for?","options":["Me","My partner","A parent","A friend"]}],"look":"tiles"}$seed$::jsonb, $seed${"html":"<div class=\"sp-none\" aria-hidden=\"true\"></div>","css":".gros-root .sp-none { display: none }","interaction":{"kind":"none"},"boundSlots":[],"layout":"split","copy":{"heading":"Finding a gift?","body":"We only send ideas that fit"},"look":"tiles","questions":[{"text":"Who are you shopping for?","options":["Me","My partner","A parent","A friend"]}],"detected":{"colors":[],"classes":["sp-none"]}}$seed$::jsonb, 2, $seed$[]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0234';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0235', 'what-is-stopping-you', 'What is stopping you?',
  'Names the doubt, so your welcome emails can answer it.',
  'Questions', array['questions', 'quiz', 'first-party data', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0235', 1, $seed$<div class="sp-none" aria-hidden="true"></div>$seed$, $seed$.sp-none { display: none; }$seed$,
  $seed${"colors":[],"texts":[],"nextClass":null,"layout":"split","copy":{"heading":"Not sure yet?","body":"Tell us and we will help"},"questions":[{"text":"What is holding you back?","options":["The price","Shipping time","Will it suit me?","Just browsing"]}]}$seed$::jsonb, $seed${"html":"<div class=\"sp-none\" aria-hidden=\"true\"></div>","css":".gros-root .sp-none { display: none }","interaction":{"kind":"none"},"boundSlots":[],"layout":"split","copy":{"heading":"Not sure yet?","body":"Tell us and we will help"},"questions":[{"text":"What is holding you back?","options":["The price","Shipping time","Will it suit me?","Just browsing"]}],"detected":{"colors":[],"classes":["sp-none"]}}$seed$::jsonb, 2, $seed$[]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0235';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0236', 'what-matters-most', 'What matters most?',
  'Tells you which benefit to lead with in emails.',
  'Questions', array['questions', 'quiz', 'first-party data', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0236', 1, $seed$<div class="sp-none" aria-hidden="true"></div>$seed$, $seed$.sp-none { display: none; }$seed$,
  $seed${"colors":[],"texts":[],"nextClass":null,"layout":"split","copy":{"heading":"Help us help you","body":"We send what fits, nothing else"},"questions":[{"text":"What matters most to you?","options":["Quality","Price","Speed","Style"]}],"look":"tiles"}$seed$::jsonb, $seed${"html":"<div class=\"sp-none\" aria-hidden=\"true\"></div>","css":".gros-root .sp-none { display: none }","interaction":{"kind":"none"},"boundSlots":[],"layout":"split","copy":{"heading":"Help us help you","body":"We send what fits, nothing else"},"look":"tiles","questions":[{"text":"What matters most to you?","options":["Quality","Price","Speed","Style"]}],"detected":{"colors":[],"classes":["sp-none"]}}$seed$::jsonb, 2, $seed$[]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0236';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0237', 'your-level', 'Your level',
  'For sport, craft and skincare: new, regular or expert.',
  'Questions', array['questions', 'quiz', 'first-party data', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0237', 1, $seed$<div class="sp-none" aria-hidden="true"></div>$seed$, $seed$.sp-none { display: none; }$seed$,
  $seed${"colors":[],"texts":[],"nextClass":null,"layout":"split","copy":{"heading":"Where are you at?","body":"So our tips fit your level"},"questions":[{"text":"What is your level?","options":["Beginner","Regular","Pro"]}],"look":"levels"}$seed$::jsonb, $seed${"html":"<div class=\"sp-none\" aria-hidden=\"true\"></div>","css":".gros-root .sp-none { display: none }","interaction":{"kind":"none"},"boundSlots":[],"layout":"split","copy":{"heading":"Where are you at?","body":"So our tips fit your level"},"look":"levels","questions":[{"text":"What is your level?","options":["Beginner","Regular","Pro"]}],"detected":{"colors":[],"classes":["sp-none"]}}$seed$::jsonb, 2, $seed$[]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0237';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0238', 'your-budget', 'Your budget',
  'Lets a flow show products in the right price range.',
  'Questions', array['questions', 'quiz', 'first-party data', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0238', 1, $seed$<div class="sp-none" aria-hidden="true"></div>$seed$, $seed$.sp-none { display: none; }$seed$,
  $seed${"colors":[],"texts":[],"nextClass":null,"layout":"split","copy":{"heading":"No surprises","body":"So we send ideas in your range"},"questions":[{"text":"What do you usually spend?","options":["Under $25","$25 to $50","$50 to $100","Over $100"]}],"look":"tiles"}$seed$::jsonb, $seed${"html":"<div class=\"sp-none\" aria-hidden=\"true\"></div>","css":".gros-root .sp-none { display: none }","interaction":{"kind":"none"},"boundSlots":[],"layout":"split","copy":{"heading":"No surprises","body":"So we send ideas in your range"},"look":"tiles","questions":[{"text":"What do you usually spend?","options":["Under $25","$25 to $50","$50 to $100","Over $100"]}],"detected":{"colors":[],"classes":["sp-none"]}}$seed$::jsonb, 2, $seed$[]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0238';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0239', 'pick-your-style', 'Pick your style',
  'For fashion, home and beauty: their taste in one tap.',
  'Questions', array['questions', 'quiz', 'first-party data', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0239', 1, $seed$<div class="sp-none" aria-hidden="true"></div>$seed$, $seed$.sp-none { display: none; }$seed$,
  $seed${"colors":[],"texts":[],"nextClass":null,"layout":"split","copy":{"heading":"What is your look?","body":"We send more of what you like"},"questions":[{"text":"Which style is you?","options":["Clean","Bold","Retro","Minimal"]}],"look":"tiles"}$seed$::jsonb, $seed${"html":"<div class=\"sp-none\" aria-hidden=\"true\"></div>","css":".gros-root .sp-none { display: none }","interaction":{"kind":"none"},"boundSlots":[],"layout":"split","copy":{"heading":"What is your look?","body":"We send more of what you like"},"look":"tiles","questions":[{"text":"Which style is you?","options":["Clean","Bold","Retro","Minimal"]}],"detected":{"colors":[],"classes":["sp-none"]}}$seed$::jsonb, 2, $seed$[]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0239';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0240', 'this-or-that', 'This or that',
  'Two big choices. The fastest quiz to answer.',
  'Questions', array['questions', 'quiz', 'first-party data', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0240', 1, $seed$<div class="sp-none" aria-hidden="true"></div>$seed$, $seed$.sp-none { display: none; }$seed$,
  $seed${"colors":[],"texts":[],"nextClass":null,"layout":"split","copy":{"heading":"This or that?","body":"Tap your side"},"questions":[{"text":"Which one is more you?","options":["Dark","Light"]}],"look":"versus"}$seed$::jsonb, $seed${"html":"<div class=\"sp-none\" aria-hidden=\"true\"></div>","css":".gros-root .sp-none { display: none }","interaction":{"kind":"none"},"boundSlots":[],"layout":"split","copy":{"heading":"This or that?","body":"Tap your side"},"look":"versus","questions":[{"text":"Which one is more you?","options":["Dark","Light"]}],"detected":{"colors":[],"classes":["sp-none"]}}$seed$::jsonb, 2, $seed$[]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0240';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0241', 'find-your-size', 'Find your size',
  'For clothing: know their size before the first email.',
  'Questions', array['questions', 'quiz', 'first-party data', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0241', 1, $seed$<div class="sp-none" aria-hidden="true"></div>$seed$, $seed$.sp-none { display: none; }$seed$,
  $seed${"colors":[],"texts":[],"nextClass":null,"layout":"split","copy":{"heading":"Made to fit","body":"So we only send what fits you"},"questions":[{"text":"What size do you wear?","options":["XS","S","M","L","XL","2XL"]}],"look":"chips"}$seed$::jsonb, $seed${"html":"<div class=\"sp-none\" aria-hidden=\"true\"></div>","css":".gros-root .sp-none { display: none }","interaction":{"kind":"none"},"boundSlots":[],"layout":"split","copy":{"heading":"Made to fit","body":"So we only send what fits you"},"look":"chips","questions":[{"text":"What size do you wear?","options":["XS","S","M","L","XL","2XL"]}],"detected":{"colors":[],"classes":["sp-none"]}}$seed$::jsonb, 2, $seed$[]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0241';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0242', 'what-to-send', 'What should we send?',
  'They choose the emails, so more of them get opened.',
  'Questions', array['questions', 'quiz', 'first-party data', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0242', 1, $seed$<div class="sp-none" aria-hidden="true"></div>$seed$, $seed$.sp-none { display: none; }$seed$,
  $seed${"colors":[],"texts":[],"nextClass":null,"layout":"split","copy":{"heading":"Your inbox, your rules","body":"Pick what you want to hear about"},"questions":[{"text":"What do you want most?","options":["New arrivals","Restocks","Deals","Tips and guides"]}],"look":"tiles"}$seed$::jsonb, $seed${"html":"<div class=\"sp-none\" aria-hidden=\"true\"></div>","css":".gros-root .sp-none { display: none }","interaction":{"kind":"none"},"boundSlots":[],"layout":"split","copy":{"heading":"Your inbox, your rules","body":"Pick what you want to hear about"},"look":"tiles","questions":[{"text":"What do you want most?","options":["New arrivals","Restocks","Deals","Tips and guides"]}],"detected":{"colors":[],"classes":["sp-none"]}}$seed$::jsonb, 2, $seed$[]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0242';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0243', 'shopping-type', 'What is your shopping type?',
  'Three playful questions that sort planners from impulse buyers.',
  'Questions', array['questions', 'quiz', 'first-party data', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0243', 1, $seed$<div class="sp-none" aria-hidden="true"></div>$seed$, $seed$.sp-none { display: none; }$seed$,
  $seed${"colors":[],"texts":[],"nextClass":null,"layout":"split","copy":{"heading":"Your shopping type","body":"Three questions, no wrong answers"},"questions":[{"text":"How do you usually shop?","options":["I plan ahead","I buy on a whim","I wait for a deal"]},{"text":"Where do you spot new things?","options":["Social media","Friends","Search","In stores"]},{"text":"How often do you treat yourself?","options":["Every week","Every month","Now and then"]}]}$seed$::jsonb, $seed${"html":"<div class=\"sp-none\" aria-hidden=\"true\"></div>","css":".gros-root .sp-none { display: none }","interaction":{"kind":"none"},"boundSlots":[],"layout":"split","copy":{"heading":"Your shopping type","body":"Three questions, no wrong answers"},"questions":[{"text":"How do you usually shop?","options":["I plan ahead","I buy on a whim","I wait for a deal"]},{"text":"Where do you spot new things?","options":["Social media","Friends","Search","In stores"]},{"text":"How often do you treat yourself?","options":["Every week","Every month","Now and then"]}],"detected":{"colors":[],"classes":["sp-none"]}}$seed$::jsonb, 2, $seed$[]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0243';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0244', 'where-are-you', 'Where are you?',
  'For stores that ship abroad: right prices, right delivery times.',
  'Questions', array['questions', 'quiz', 'first-party data', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0244', 1, $seed$<div class="sp-none" aria-hidden="true"></div>$seed$, $seed$.sp-none { display: none; }$seed$,
  $seed${"colors":[],"texts":[],"nextClass":null,"layout":"split","copy":{"heading":"Where to?","body":"So the news we send is for your country"},"questions":[{"text":"Where are you shopping from?","options":["United States","Canada","United Kingdom","Australia","Europe","Somewhere else"]}]}$seed$::jsonb, $seed${"html":"<div class=\"sp-none\" aria-hidden=\"true\"></div>","css":".gros-root .sp-none { display: none }","interaction":{"kind":"none"},"boundSlots":[],"layout":"split","copy":{"heading":"Where to?","body":"So the news we send is for your country"},"questions":[{"text":"Where are you shopping from?","options":["United States","Canada","United Kingdom","Australia","Europe","Somewhere else"]}],"detected":{"colors":[],"classes":["sp-none"]}}$seed$::jsonb, 2, $seed$[]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0244';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0253', 'before-you-go', 'Before you go',
  'For the visitor who is leaving. One last fair offer, on a coupon.',
  'Sign-up', array['welcome offer', 'leaving', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0253', 1, $seed$<div class="pz-coupon"><span class="pz-worth"><b class="pz-value">10%</b> <span class="pz-off">Off</span></span><span class="pz-stub">Yours</span></div>$seed$, $seed$.pz-coupon { display: flex; align-items: stretch; width: 290px; max-width: 100%; margin: 0 auto; min-height: 96px; border-radius: 14px; background: #dd1d1d; color: #ffffff; -webkit-mask: radial-gradient(circle 11px at 200px 0, transparent 98%, #000) center / 100% 51% top no-repeat, radial-gradient(circle 11px at 200px 100%, transparent 98%, #000) bottom / 100% 51% no-repeat; mask: radial-gradient(circle 11px at 200px 0, transparent 98%, #000) top / 100% 51% no-repeat, radial-gradient(circle 11px at 200px 100%, transparent 98%, #000) bottom / 100% 51% no-repeat; }
.pz-worth { flex: 0 0 200px; display: flex; flex-direction: column; align-items: center; justify-content: center; font-size: 16px; font-weight: 700; line-height: 1.1; padding: 10px; border-right: 2px dashed #ffffff; }
.pz-value { font-size: 36px; font-weight: 800; }
.pz-stub { flex: 1; display: flex; align-items: center; justify-content: center; font-size: 17px; font-weight: 800; }$seed$,
  $seed${"colors":[{"literal":"#dd1d1d","slot":"primary"},{"literal":"#ffffff","slot":"onPrimary"}],"texts":[{"className":"pz-value","slot":"offerValue"},{"className":"pz-off","slot":"offerSuffix"}],"nextClass":null,"layout":"split","copy":{"heading":"Before you go, take","body":"It would be a shame to leave it here","nextLabel":"Take it with me"}}$seed$::jsonb, $seed${"html":"<div class=\"pz-coupon\"><span class=\"pz-worth\"><b class=\"pz-value\">{{gros:offerValue}}</b> <span class=\"pz-off\">{{gros:offerSuffix}}</span></span><span class=\"pz-stub\">Yours</span></div>","css":".gros-root .pz-coupon { display: flex; align-items: stretch; width: 290px; max-width: 100%; margin: 0 auto; min-height: 96px; border-radius: 14px; background: var(--gp-primary, #dd1d1d); color: var(--gp-on-primary, #ffffff); -webkit-mask: radial-gradient(circle 11px at 200px 0, transparent 98%, #000) center / 100% 51% top no-repeat, radial-gradient(circle 11px at 200px 100%, transparent 98%, #000) bottom / 100% 51% no-repeat; mask: radial-gradient(circle 11px at 200px 0, transparent 98%, #000) top / 100% 51% no-repeat, radial-gradient(circle 11px at 200px 100%, transparent 98%, #000) bottom / 100% 51% no-repeat }\n.gros-root .pz-worth { flex: 0 0 200px; display: flex; flex-direction: column; align-items: center; justify-content: center; font-size: 16px; font-weight: 700; line-height: 1.1; padding: 10px; border-right: 2px dashed var(--gp-on-primary, #ffffff) }\n.gros-root .pz-value { font-size: 36px; font-weight: 800 }\n.gros-root .pz-stub { flex: 1; display: flex; align-items: center; justify-content: center; font-size: 17px; font-weight: 800 }","interaction":{"kind":"none"},"boundSlots":["offerValue","offerSuffix"],"layout":"split","copy":{"heading":"Before you go, take","body":"It would be a shame to leave it here","nextLabel":"Take it with me"},"detected":{"colors":[{"literal":"#000000","count":4},{"literal":"#ffffff","count":2},{"literal":"#dd1d1d","count":1}],"classes":["pz-coupon","pz-stub","pz-value","pz-worth","pz-off"]}}$seed$::jsonb, 2, $seed$[]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0253';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0254', 'members-only', 'Members only',
  'A club, not a coupon. For premium brands.',
  'Sign-up', array['members', 'premium', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0254', 1, $seed$<div class="pz-pass"><i class="pz-crown"></i><span class="pz-name">Member</span><span class="pz-line"></span></div>$seed$, $seed$.pz-pass { position: relative; width: 230px; height: 132px; margin: 0 auto; border-radius: 16px; background: linear-gradient(135deg, color-mix(in srgb, var(--gp-accent) 60%, transparent), transparent 60%), var(--gp-accent); color: var(--gp-surface); text-align: left; transform: rotate(-3deg); }
.pz-crown { position: absolute; left: 18px; top: 16px; width: 38px; height: 38px; --pz-a: url(data:image/webp;base64,UklGRmgDAABXRUJQVlA4TFwDAAAvv8AvEKDgNpIkSeL/nz2Yygw3j7a5dyPg1LYaQEqDCXoUzMxuNCAkQrCCiAjBB4cu5YPERpIkJauK29zMds8u8Lfq1//+51cnzDXGZc1H41vp4u3iu3Jrx8FHOaVD9Gc06RyBhxKdjfcUjxU3vQnHS/G+Rr1FkdKmN6HmPYZ2jcRByaqxcVR203yY3sTBYTk9jT6NpmVNb8K888Cn5YJrELep6U3IoWm6gxIYlihtnndQJU1vwhEoXnW3dLr8KmjGpNh5UmoyMXT98zI/T2pfs+C6cPllf5zHHR+0zFrbiNXex2XGh06Dz941GbI7MJPstoNgOVszj8JqU52M3iA++unbZvJz/9hr5lpim8g7LbDZzMsGPvmHMxdcHJvtIhw3PqGVD8Nbb5goWRxMLji9vSY6H032xpud71prgYUS8XmSs2PXe++a+Q5qayBnX76Dzpo42RqI2bZnqTmWiocm++4y7DRRW1Ekd3H5LifwrGNmhaw8DG96wn2jqdmLoRsDNV08bbTEYsnxLLyvAgttY7XshYGYHsEW+sPskdGsHC0Z8u1guZzxHMoZjDfV29E0Pt78Gr9Bz8wqSQ/UfPcWbubtBz7hgZxfBobbxQVxwwMxX0LN+tisk5OZLtamMNpE3xFNDmcipzDaApeUOJuJnMNpB8zODupkZnK8ihr3gbmCBAcysQjPNcdFxXMDkdjDxZqom6LI51ywV2RI9LO5hjzPWM5hqqm5K4Y+zVgmYKglLiv5MBE53sZl2sZ1ZWcG8ppTeEbdF2WuOVnIUa145Bzkl05GJuAXTkZGYLOo0BVozSJD1yE0iwjd9qacjMByMgOryRCsJkOwmgzBajIEq8kQrCZTsJiMwWIyBovJGCwmY7CYjMFiMgdrySCsJYOwlgzCWjIIa8kgrCWTsJSMwlIyCkvJKCwlo7CUjMJSMgsryTCsJMOwkgzDSjIMK8kwrCTXoPWl61nGYYk8yzhsE7nwK8RtIhZ+A71N+MKvKJfIs8zDDnmUC7BL1MovoRdadVVfeYmVP4FRaNXVeOX1Lvtu/V5l4a3fo1yBZeQKLCNXYBm5AsvIHVhFLsEqcglWkUuwilyCVWR5yKytMi1iLKv8C8rN/3vQIZrt/p20As91mVW//vc//3EZCw==); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat; background: var(--gp-surface); }
.pz-name { position: absolute; left: 20px; bottom: 34px; font-size: 20px; font-weight: 800; }
.pz-line { position: absolute; left: 20px; right: 70px; bottom: 20px; height: 5px; border-radius: 5px; background: var(--gp-surface); opacity: .5; }$seed$,
  $seed${"colors":[],"texts":[],"nextClass":null,"layout":"split","copy":{"heading":"Members get","body":"First to know, first to buy","nextLabel":"Become a member"}}$seed$::jsonb, $seed${"html":"<div class=\"pz-pass\"><i class=\"pz-crown\"></i><span class=\"pz-name\">Member</span><span class=\"pz-line\"></span></div>","css":".gros-root .pz-pass { position: relative; width: 230px; height: 132px; margin: 0 auto; border-radius: 16px; background: linear-gradient(135deg, color-mix(in srgb, var(--gp-accent) 60%, transparent), transparent 60%), var(--gp-accent); color: var(--gp-surface); text-align: left; transform: rotate(-3deg) }\n.gros-root .pz-crown { position: absolute; left: 18px; top: 16px; width: 38px; height: 38px; --pz-a: url(data:image/webp;base64,UklGRmgDAABXRUJQVlA4TFwDAAAvv8AvEKDgNpIkSeL/nz2Yygw3j7a5dyPg1LYaQEqDCXoUzMxuNCAkQrCCiAjBB4cu5YPERpIkJauK29zMds8u8Lfq1//+51cnzDXGZc1H41vp4u3iu3Jrx8FHOaVD9Gc06RyBhxKdjfcUjxU3vQnHS/G+Rr1FkdKmN6HmPYZ2jcRByaqxcVR203yY3sTBYTk9jT6NpmVNb8K888Cn5YJrELep6U3IoWm6gxIYlihtnndQJU1vwhEoXnW3dLr8KmjGpNh5UmoyMXT98zI/T2pfs+C6cPllf5zHHR+0zFrbiNXex2XGh06Dz941GbI7MJPstoNgOVszj8JqU52M3iA++unbZvJz/9hr5lpim8g7LbDZzMsGPvmHMxdcHJvtIhw3PqGVD8Nbb5goWRxMLji9vSY6H032xpud71prgYUS8XmSs2PXe++a+Q5qayBnX76Dzpo42RqI2bZnqTmWiocm++4y7DRRW1Ekd3H5LifwrGNmhaw8DG96wn2jqdmLoRsDNV08bbTEYsnxLLyvAgttY7XshYGYHsEW+sPskdGsHC0Z8u1guZzxHMoZjDfV29E0Pt78Gr9Bz8wqSQ/UfPcWbubtBz7hgZxfBobbxQVxwwMxX0LN+tisk5OZLtamMNpE3xFNDmcipzDaApeUOJuJnMNpB8zODupkZnK8ihr3gbmCBAcysQjPNcdFxXMDkdjDxZqom6LI51ywV2RI9LO5hjzPWM5hqqm5K4Y+zVgmYKglLiv5MBE53sZl2sZ1ZWcG8ppTeEbdF2WuOVnIUa145Bzkl05GJuAXTkZGYLOo0BVozSJD1yE0iwjd9qacjMByMgOryRCsJkOwmgzBajIEq8kQrCZTsJiMwWIyBovJGCwmY7CYjMFiMgdrySCsJYOwlgzCWjIIa8kgrCWTsJSMwlIyCkvJKCwlo7CUjMJSMgsryTCsJMOwkgzDSjIMK8kwrCTXoPWl61nGYYk8yzhsE7nwK8RtIhZ+A71N+MKvKJfIs8zDDnmUC7BL1MovoRdadVVfeYmVP4FRaNXVeOX1Lvtu/V5l4a3fo1yBZeQKLCNXYBm5AsvIHVhFLsEqcglWkUuwilyCVWR5yKytMi1iLKv8C8rN/3vQIZrt/p20As91mVW//vc//3EZCw==); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat; background: var(--gp-surface) }\n.gros-root .pz-name { position: absolute; left: 20px; bottom: 34px; font-size: 20px; font-weight: 800 }\n.gros-root .pz-line { position: absolute; left: 20px; right: 70px; bottom: 20px; height: 5px; border-radius: 5px; background: var(--gp-surface); opacity: .5 }","interaction":{"kind":"none"},"boundSlots":[],"layout":"split","copy":{"heading":"Members get","body":"First to know, first to buy","nextLabel":"Become a member"},"detected":{"colors":[],"classes":["pz-crown","pz-line","pz-name","pz-pass"]}}$seed$::jsonb, 2, $seed$[]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0254';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0255', 'the-good-stuff', 'The good stuff, weekly',
  'A plain, friendly newsletter sign-up.',
  'Sign-up', array['newsletter', 'simple', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0255', 1, $seed$<div class="pz-mail"></div>$seed$, $seed$.pz-mail { width: 120px; height: 104px; margin: 0 auto; --pz-a: url(data:image/webp;base64,UklGRsYDAABXRUJQVlA4TLkDAAAvv8AvEIAkSW7YZv7/bDshsIsFjkkEm8hWa6WkY1KhJGqQhBtMkPfpUIGEW10Hbts4ksbG9Wyf9bV5AOv89u8//1aB4gSXAfCMBhgugaNOOASABzVAYC6Qn9duuoJYwGh4WKMwx9MYeFpjOPr1j4+TehWh4XmNH9Eg4IGN0J4EIKRxFMXpe3itD4CJlzT7x3mTvAfyx3mTTWsXKIAQ/70KwTGnnN8rC4cQoH1wCCH66sBv6q5RCCEuPPsNC+PeARdjvSH6cKuVipzRCxJItWtSfRj44ynPuTyhBPi9m/5+CmT6APgVdkyKYTiNTAj6tFY0Rp6SFPFfW1GkPDARYnuNKpS4gGRV4ogaKAl12ns7Z22KocuFNyCs8l0lhJ3PgbLLryrRP/gtiF3O6hoYCU2oXf7mGgy0ckMJEq363TEgJJGVHTioz3uTQP4qxWxMKlzoxLEUVNwHA5YtNQ4E2SnGcaR4cR3Fy5KKGVsvuimkJxAf5dUzdQTxUV5MSgNYU9yGGikIUT4/pCcgp5j0kJ6DFOWzQ3oQYpTPDelRqFE+NaRPYy6RGdLDMET5wJCehiPKp4X0PCxRPiukB+KJ8kkhPRFXlI9JKpHYonxGSA/FF+UTQnoqxig/H9JjsUb52RrBeKP8ZEjPYnTzze0wUUwfPlMHbBQrui8Gr1JDFvGnj97XqoHMl3AHhhPgotWPH4Aa2N4rmZvGqIudUfvVXKkwZl28fVB+/tFQFsMuOuN+F99SFMNGqx5B7V3Qp1bDz34ufxnlxd79PcNUEMNuRHnx7Fooh1m3EomUbkrFMOpuImyfWDtKYdL9KN8M6T2FMGglxbRCelfr4L57Xi3KVyFdmvkIxq77/h2AkdrsU+GYNxjDUf7RIF0NYPp6r0QjpItX55mx8IlkK4oZNM7Uo56Qi3FdizHN6HW1BIexLQg1zIw9b/JwAKFPs0xYf5P9+DzKqQxSDpLf/4GxL84kUddHIzQ1iN3BmsPtaI1hdrim8DpeQ1i9QDM4vUIjGL1EE/i8RgPYvEh+XF4lOyYvkxuP18mMxQvlxeGVsmLwUjnRvVZGZC+WD9WrZUP0crnQvF4mJB8gD4pPkAXBR8gBaPscAWHchq6PkTZuA7fpg0T1IXq+SEQfvOWThGvj9tD7bP5UnE3/GLdHuokXPki4OHAVBiD69kVCIcDEccPQp2/RA4IlgVD4yzcJp9SxCzGK/ds3iW0YuZBD3TZuG8VxjBtJ3TZu5P3jdpoadta4qeePW3t++/efvyphAQA=); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat; }$seed$,
  $seed${"colors":[],"texts":[],"nextClass":null,"layout":"split","copy":{"heading":"Join our letter for","body":"Good things, once in a while. No spam","nextLabel":"Count me in"}}$seed$::jsonb, $seed${"html":"<div class=\"pz-mail\"></div>","css":".gros-root .pz-mail { width: 120px; height: 104px; margin: 0 auto; --pz-a: url(data:image/webp;base64,UklGRsYDAABXRUJQVlA4TLkDAAAvv8AvEIAkSW7YZv7/bDshsIsFjkkEm8hWa6WkY1KhJGqQhBtMkPfpUIGEW10Hbts4ksbG9Wyf9bV5AOv89u8//1aB4gSXAfCMBhgugaNOOASABzVAYC6Qn9duuoJYwGh4WKMwx9MYeFpjOPr1j4+TehWh4XmNH9Eg4IGN0J4EIKRxFMXpe3itD4CJlzT7x3mTvAfyx3mTTWsXKIAQ/70KwTGnnN8rC4cQoH1wCCH66sBv6q5RCCEuPPsNC+PeARdjvSH6cKuVipzRCxJItWtSfRj44ynPuTyhBPi9m/5+CmT6APgVdkyKYTiNTAj6tFY0Rp6SFPFfW1GkPDARYnuNKpS4gGRV4ogaKAl12ns7Z22KocuFNyCs8l0lhJ3PgbLLryrRP/gtiF3O6hoYCU2oXf7mGgy0ckMJEq363TEgJJGVHTioz3uTQP4qxWxMKlzoxLEUVNwHA5YtNQ4E2SnGcaR4cR3Fy5KKGVsvuimkJxAf5dUzdQTxUV5MSgNYU9yGGikIUT4/pCcgp5j0kJ6DFOWzQ3oQYpTPDelRqFE+NaRPYy6RGdLDMET5wJCehiPKp4X0PCxRPiukB+KJ8kkhPRFXlI9JKpHYonxGSA/FF+UTQnoqxig/H9JjsUb52RrBeKP8ZEjPYnTzze0wUUwfPlMHbBQrui8Gr1JDFvGnj97XqoHMl3AHhhPgotWPH4Aa2N4rmZvGqIudUfvVXKkwZl28fVB+/tFQFsMuOuN+F99SFMNGqx5B7V3Qp1bDz34ufxnlxd79PcNUEMNuRHnx7Fooh1m3EomUbkrFMOpuImyfWDtKYdL9KN8M6T2FMGglxbRCelfr4L57Xi3KVyFdmvkIxq77/h2AkdrsU+GYNxjDUf7RIF0NYPp6r0QjpItX55mx8IlkK4oZNM7Uo56Qi3FdizHN6HW1BIexLQg1zIw9b/JwAKFPs0xYf5P9+DzKqQxSDpLf/4GxL84kUddHIzQ1iN3BmsPtaI1hdrim8DpeQ1i9QDM4vUIjGL1EE/i8RgPYvEh+XF4lOyYvkxuP18mMxQvlxeGVsmLwUjnRvVZGZC+WD9WrZUP0crnQvF4mJB8gD4pPkAXBR8gBaPscAWHchq6PkTZuA7fpg0T1IXq+SEQfvOWThGvj9tD7bP5UnE3/GLdHuokXPki4OHAVBiD69kVCIcDEccPQp2/RA4IlgVD4yzcJp9SxCzGK/ds3iW0YuZBD3TZuG8VxjBtJ3TZu5P3jdpoadta4qeePW3t++/efvyphAQA=); background: var(--gp-accent); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat }","interaction":{"kind":"none"},"boundSlots":[],"layout":"split","copy":{"heading":"Join our letter for","body":"Good things, once in a while. No spam","nextLabel":"Count me in"},"detected":{"colors":[],"classes":["pz-mail"]}}$seed$::jsonb, 2, $seed$[]$seed$::jsonb,
  'From the owner''s 100 concepts');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0255';
-- The library shows the newest first: this order, then the two first styles.
update public.popup_templates t set updated_at = now() - o.place * interval '1 second'
from unnest(array['spin-to-win', 'scratch-card', 'product-finder', 'mystery-offer', 'pick-a-gift', 'pick-a-card', 'slot-machine', 'plinko', 'yes-or-no', 'quick-quiz', 'press-and-hold', 'welcome-offer', 'roll-the-dice', 'capsule-machine', 'magic-ball', 'bubble-wrap', 'lucky-draw', 'pick-an-envelope', 'piggy-bank', 'choose-a-door', 'treasure-chest', 'fortune-cookie', 'break-the-egg', 'pop-a-balloon', 'wish-on-a-star', 'lucky-clover', 'golden-ticket', 'lift-a-cup', 'treasure-map', 'lucky-number', 'heads-or-tails', 'how-did-you-find-us', 'what-brings-you-here', 'who-is-it-for', 'what-is-stopping-you', 'what-matters-most', 'your-level', 'your-budget', 'pick-your-style', 'this-or-that', 'find-your-size', 'what-to-send', 'shopping-type', 'where-are-you', 'before-you-go', 'members-only', 'the-good-stuff']) with ordinality o(slug, place)
where t.slug = o.slug;
