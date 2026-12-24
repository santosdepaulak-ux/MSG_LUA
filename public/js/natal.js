import { api } from './api.js';
import { natalHeartMarkup, playUnlockReveal } from './reveal.js';

const MESSAGE = 'Feliz Natal Lua, me perdoa por fazer do seu final de ano esse CAOS… Saiba que não era nada disso que eu queria, só queria poder te fazer feliz e te amar! E isso não vai mudar, antes eu tinha medo de que se a gente se afastasse não voltássemos a sentir oque sentimos novamente… Mas hoje eu vejo que meu amor por você ultrapassou as barreiras de “tempo” e que meu amor por você vai esperar quando tempo for necessário, caso prefira se afastar por conta de tudo isso saiba que eu vou te entender e não vou te procurar… mas quero que saiba que todas as vezes que olhar pra mim seja com eu vendo ou não, na minha cabeça só vai passar uma coisa… Você.';

const CHOICES = ['Até Algum Dia…', 'Não Quero Parar'];
const REVEAL_KEY = 'lua_natal_reveal';

function ensureNatalStyles() {
  if (document.querySelector('link[data-lua-natal]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/css/natal.css';
  link.dataset.luaNatal = '1';
  document.head.appendChild(link);
}

function consumeReveal() {
  try {
    const seen = sessionStorage.getItem(REVEAL_KEY) === '1';
    sessionStorage.removeItem(REVEAL_KEY);
    return seen;
  } catch {
    return false;
  }
}

export async function showNatalWelcome() {
  ensureNatalStyles();
  if (!consumeReveal()) await playUnlockReveal({ natal: true });
  if (document.querySelector('.natal-letter')) return;

  return new Promise((resolve) => {
    const stage = document.createElement('div');
    stage.className = 'natal-letter';
    stage.setAttribute('role', 'dialog');
    stage.setAttribute('aria-modal', 'true');
    stage.setAttribute('aria-labelledby', 'natal-letter-title');

    const card = document.createElement('article');
    card.className = 'natal-card';

    const heart = document.createElement('div');
    heart.className = 'natal-card-heart';
    heart.innerHTML = natalHeartMarkup();

    const title = document.createElement('h2');
    title.id = 'natal-letter-title';
    title.textContent = 'Feliz Natal, Lua';

    const text = document.createElement('p');
    text.className = 'natal-card-text';
    text.textContent = MESSAGE;

    const actions = document.createElement('div');
    actions.className = 'natal-actions';

    const error = document.createElement('p');
    error.className = 'natal-error';
    error.hidden = true;

    CHOICES.forEach((choice) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = choice === 'Não Quero Parar' ? 'natal-stay' : 'natal-leave';
      button.textContent = choice;
      button.addEventListener('click', async () => {
        actions.querySelectorAll('button').forEach((node) => { node.disabled = true; });
        error.hidden = true;
        try {
          await api('/api/natal/choice', { method: 'POST', json: { choice } });
          stage.classList.add('is-leaving');
          window.setTimeout(() => {
            stage.remove();
            resolve(choice);
          }, 280);
        } catch (err) {
          error.hidden = false;
          error.textContent = err.message || 'Não foi possível guardar a escolha.';
          actions.querySelectorAll('button').forEach((node) => { node.disabled = false; });
        }
      });
      actions.appendChild(button);
    });

    card.append(heart, title, text, actions, error);
    stage.appendChild(card);
    document.body.appendChild(stage);
    actions.querySelector('button')?.focus();
  });
}
