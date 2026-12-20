const it = {
 badge:'Anteprima Windows',heading:'Il tuo Dot.<br>Su Discord.',intro:'Parla con il tuo Dot da un canale vocale privato, senza dare a Discord accesso al tuo account ChatGPT.',
 start:'Vedi i passaggi <span aria-hidden="true">↓</span>',setup:'Tre passaggi per iniziare',nav1:'Discord',nav2:'Windows',nav3:'ChatGPT',
 step1:'Aggiungi il bot',text1:'Apri Discord, scegli il server e conferma. Per la prima prova usa un canale vocale privato.',invite:'Aggiungi a Discord <span aria-hidden="true">↗</span>',note1:'L’invito funziona già. Non installa nulla sul tuo PC e non avvia una chiamata.',
 step2:'Installa su Windows',text2:'La versione nativa userà un unico installer Windows da aprire e confermare. Niente ZIP da estrarre, niente Ubuntu da configurare.',unavailable:'Installer nativo non ancora disponibile',note2:'Il download dell’installer non è ancora disponibile.',
 step3:'Accedi e avvia la chiamata',text3:'Dopo il setup, accedi una volta dal browser dedicato. Quando il ponte è attivo, usa <code>/dot join</code> per entrare e <code>/dot leave</code> per uscire.',
 note3:'Questa pagina non chiede password, token o accesso alla tua sessione ChatGPT.',back:'← Indietro',next:'Avanti →',
 advanced:'Stai già provando l’anteprima tecnica?',advancedText:'La configurazione precedente con WSL è per le prove tecniche. Non è l’installer nativo per Windows.',devLink:'Apri la guida tecnica ↗',footer:'Progetto indipendente. Non affiliato a OpenAI o Discord.',releases:'Note delle versioni ↗'
};
const nodes = [...document.querySelectorAll('[data-copy]')];
const original = new Map(nodes.map(node => [node,node.innerHTML]));
const language = document.querySelector('#language');
const selector = document.querySelector('#locale');
const messages = {en: {},it,...globalThis.bridgeLocales};
const titles = {en:['Language','Setup steps'],it:['Lingua','Passaggi della configurazione'],es:['Idioma','Pasos de configuración'],fr:['Langue','Étapes de configuration'],de:['Sprache','Einrichtungsschritte'],'pt-BR':['Idioma','Etapas da configuração'],'zh-CN':['语言','设置步骤'],ja:['言語','設定の手順'],ko:['언어','설정 단계']};
const stepNav = document.querySelector('.step-nav');
const actions = document.querySelector('.step-actions');
const panels = [...document.querySelectorAll('[data-step]')];
const buttons = [...document.querySelectorAll('[data-jump]')];
const back = document.querySelector('#back'), next = document.querySelector('#next');
let current = 0;
function chooseLanguage(lang) {
 document.documentElement.lang = lang;
 for (const node of nodes) node.innerHTML = messages[lang][node.dataset.copy] ?? original.get(node);
 language.value = lang;
 language.setAttribute('aria-label',titles[lang][0]);
 stepNav.setAttribute('aria-label',titles[lang][1]);
}
function chooseStep(value,focus=false) {
 current = value;
 panels.forEach((panel,index) => { panel.hidden = index !== current; });
 buttons.forEach((button,index) => {
  if(index === current) button.setAttribute('aria-current','step');
  else button.removeAttribute('aria-current');
 });
 back.disabled = current === 0;
 next.disabled = current === panels.length - 1;
 if(focus) panels[current].querySelector('h3').focus();
}
selector.hidden = stepNav.hidden = actions.hidden = false;
const browserLanguage = (navigator.language || 'en').toLowerCase().split('-')[0];
let saved;
try { saved = localStorage.getItem('dot-bridge-locale'); } catch {}
chooseLanguage(Object.hasOwn(messages,saved) ? saved : ({pt:'pt-BR',zh:'zh-CN'}[browserLanguage] ?? (Object.hasOwn(messages,browserLanguage) ? browserLanguage : 'en')));
chooseStep(0);
language.addEventListener('change',() => {
 if (!Object.hasOwn(messages, language.value)) return;
 chooseLanguage(language.value);
 try { localStorage.setItem('dot-bridge-locale',language.value); } catch {}
});
buttons.forEach((button,index) => button.addEventListener('click',() => chooseStep(index,true)));
back.addEventListener('click',() => chooseStep(current-1,true));
next.addEventListener('click',() => chooseStep(current+1,true));
