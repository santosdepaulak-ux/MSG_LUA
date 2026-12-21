# Lua — mensagens locais e persistentes

Aplicativo de mensagens no estilo WhatsApp Web. Roda na sua máquina com Node.js, guarda tudo em SQLite e em pastas do próprio projeto, e continua com os mesmos dados depois de atualizar a página ou reiniciar o servidor.

## O que fica salvo

- Contas, senhas (hash bcrypt), sessões e perfil
- Conversas individuais e grupos
- Mensagens de texto, fotos, áudios e fotos de visualização única
- Confirmações de entrega e leitura, silêncio por conversa e preferências
- Mensagens apagadas e arquivos de visualização única, preservados para o painel administrativo

A fonte da verdade é o banco `data/app.db`. O navegador só guarda o token de sessão.

## Instalação

É preciso Node.js 18 ou superior.

```bash
npm install
npm start
```

Abra [http://localhost:3000](http://localhost:3000).

Na primeira execução o servidor cria:

- `data/app.db` e `data/backups/`
- `uploads/images/`, `uploads/audio/` e `uploads/avatars/`
- `viz_unic/` para fotos de visualização única

A pasta `viz_unic/` pode ser redirecionada com a variável `VIZ_UNIC_DIR`.

## Contas

Administrador criado automaticamente:

- usuário: `admin`
- senha: `admin`

O administrador entra direto no painel `/admin`. Ele não aparece nos contatos e não usa o chat.

A senha da conta e a chave são coisas separadas. Depois do usuário e da senha, o app pede a chave `LUA`. Só então a conversa ou o painel abre.

Para criar uma conta comum, use **Criar conta**, escolha a própria senha e informe a chave de registro `LUA`.

No perfil, cada pessoa pode criar um código numérico de bloqueio. Com o código ativo, abrir o app de novo pede esse código, como a senha do celular.

## Como usar

1. Cadastre duas contas comuns, cada uma em um navegador ou perfil.
2. Em **Nova conversa**, abra o outro usuário e envie texto, foto ou áudio.
3. Os tiques mostram envio, entrega e leitura. O cabeçalho mostra online ou o último horário visto.
4. Em uma foto, marque **Visualização única** antes de enviar. O destinatário abre uma vez; depois a imagem some do chat e permanece no painel admin.
5. Toque em uma mensagem para responder, encaminhar, copiar ou apagar. No celular, deslize a mensagem para a direita para responder.
6. O botão de teclado abre o teclado do próprio site, que fica abaixo da conversa e não cobre a tela.
7. Nas configurações, ative as notificações do navegador e use Adicionar à tela de início.
8. Use o sino no cabeçalho para silenciar a conversa. A preferência continua depois de reiniciar.
9. No perfil, altere nome, foto, senha, som e tema.

## Painel administrativo

Entre com `admin` / `admin`.

- Fotos de visualização única, com quem enviou, destinatários e status de abertura
- Mensagens apagadas, com busca por remetente, texto e data
- Usuários comuns, com bloqueio e desbloqueio de login
- Cadastros, onde o administrador troca a senha de qualquer conta, inclusive a própria
- Backups recentes em `data/backups/`, com restauração mediante confirmação

O sistema mantém no máximo os 20 backups mais recentes.

## Checklist de teste

1. `npm install` e `npm start` sobem o app em `http://localhost:3000`. A primeira execução cria o banco, as pastas e o usuário `admin`.
2. O cadastro só conclui com a chave `LUA`. Senha errada mostra “Usuário ou senha inválidos”. Depois da senha, a chave `LUA` é pedida de novo para abrir o app. A sessão continua após atualizar a página, e a chave volta a ser pedida.
3. `admin` / `admin` abre `/admin` depois da chave. O admin não aparece na lista de contatos e não tem chat. Na aba Cadastros ele troca senhas.
4. Duas contas trocam texto, imagem e áudio em tempo real, com tiques e presença.
5. “Apagar para todos” troca a bolha por “Mensagem apagada” nos dois lados, e o original aparece no painel. “Apagar para mim” esconde só para quem apagou.
6. Foto de visualização única abre uma vez por destinatário, some depois, fica em `viz_unic/` e aparece no repositório admin com quem enviou.
7. Silenciar a conversa, trocar avatar e nome de perfil continuam depois de reiniciar.
8. Encerrar e subir o servidor de novo mantém usuários, conversas, mensagens, mídias e configurações. Novos backups aparecem em `data/backups/`.
9. O layout funciona em tela larga e em celular.

## Celular, notificações e Railway

Nas configurações, use **Ativar notificações** e **Adicionar à tela de início**. No iPhone, o Safari só entrega notificação do sistema depois que o app está na tela de início: toque em Compartilhar e em Adicionar à Tela de Início.

O Railway usa `npm start` e a porta da variável `PORT`. Para o banco e as mídias continuarem depois de um novo deploy, monte um volume em `/data` do projeto, ou nas pastas `data`, `uploads` e `viz_unic`.

## Persistência

Cada mensagem, anexo, áudio ou cadastro dispara uma cópia do banco. Arquivos de mídia não são apagados quando a mensagem é ocultada ou a foto única é aberta.
