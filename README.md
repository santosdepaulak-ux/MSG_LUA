# Lua — mensagens locais e persistentes

Aplicativo de mensagens no estilo WhatsApp Web. Roda na sua máquina com Node.js, guarda tudo em SQLite e em pastas do próprio projeto, e continua com os mesmos dados depois de atualizar a página ou reiniciar o servidor.

## O que fica salvo

- Contas, senhas (hash bcrypt), sessões e perfil
- Conversas individuais e grupos
- Mensagens de texto, fotos, vídeos curtos, áudios, localização e fotos de visualização única
- Confirmações de entrega e leitura, silêncio por conversa e preferências
- Mensagens apagadas e arquivos de visualização única, preservados para o painel administrativo
- Reações nas mensagens e a mensagem fixada de cada conversa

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
- `uploads/images/`, `uploads/audio/`, `uploads/videos/` e `uploads/avatars/`
- `viz_unic/` para fotos de visualização única

A pasta `viz_unic/` pode ser redirecionada com a variável `VIZ_UNIC_DIR`.

## Contas

Administrador criado automaticamente:

- usuário: `admin`
- senha: `admin`

O administrador entra direto no painel `/admin`. Ele não aparece nos contatos e não usa o chat.

A senha da conta e a chave são coisas separadas. Depois do usuário e da senha, o app pede a chave `LUA`. Só então a conversa ou o painel abre. A chave é conferida no servidor: mudar a página no navegador não abre as conversas, e o servidor só aceita os scripts do próprio app. Se a chave ou o código do aparelho for digitado errado, as conversas e as cartas guardadas daquela conta somem e só o administrador restaura no painel. Quando alguém erra a chave, o administrador é avisado na hora, inclusive no celular se os avisos tiverem sido ativados uma vez em **Avisos no celular**. A pessoa também vê um botão para avisar de novo. No site publicado, o cookie da sessão só viaja em HTTPS. Se a chave for digitada errada, aparece uma tela de outro serviço. Para voltar ao pedido da chave, envie `LUA` no campo de mensagem dessa tela. O texto das mensagens fica criptografado no banco. Nas conversas aparece só o nome de cada pessoa; o @ fica visível apenas para o dono da conta. Em **Opções da conversa** dá para limpar aquela conversa só para você.

Para criar uma conta comum, use **Criar conta**, escolha a própria senha e informe a chave de registro `LUA`.

No perfil, cada pessoa pode criar um código numérico de bloqueio. Com o código ativo, abrir o app de novo pede esse código, como a senha do celular.

## Como usar

1. Cadastre duas contas comuns, cada uma em um navegador ou perfil.
2. Em **Nova conversa**, abra o outro usuário e envie texto, foto ou áudio. No computador, cole uma print com Ctrl+V ou arraste a foto para a conversa. A prévia aparece antes do envio. A lupa busca uma frase dentro da conversa, e o nome no topo abre as fotos já enviadas. O texto que você ainda não mandou fica guardado como rascunho daquela conversa. No áudio, a onda mostra o trecho e o botão de velocidade alterna 1x, 1,5x e 2x.
3. Os tiques mostram envio, entrega e leitura. O cabeçalho mostra online ou o último horário visto.
4. Em uma foto, marque **Visualização única** antes de enviar. O destinatário abre uma vez; depois a imagem some do chat e permanece no painel admin.
5. Toque em uma mensagem para responder, encaminhar, copiar, editar ou apagar. Só o autor edita o próprio texto, e a bolha passa a mostrar “editada”. No celular, deslize a mensagem para a direita para responder.
6. No celular, o campo de mensagem usa o teclado do próprio aparelho, como o do iPhone. O texto continua visível enquanto você escreve. O botão de figurinhas envia as figurinhas do pacote Lua ou uma imagem que você adicionar.
7. Nas configurações, ative as notificações do navegador e use Adicionar à tela de início. No iPhone, abra o app pelo ícone da tela de início: a sessão do Safari é recuperada e as conversas carregam. Se o ícone antigo continuar na tela, remova-o e adicione de novo para aparecer o panda. A notificação nunca mostra o nome da pessoa nem o texto da mensagem: aparece como LUA I.A com avisos aleatórios, por exemplo “Créditos renovados em: 40 dias”.
8. Use o sino no cabeçalho para silenciar a conversa por 8 horas, 1 dia ou sempre. A preferência continua depois de reiniciar.
9. No menu **⋯** da conversa: papel de parede só para você e mensagens temporárias (30s, 1h, 1 dia ou 7 dias). No celular esse menu também reúne busca, fotos e silêncio. Toque numa mensagem para abrir o menu com ícones. Role para cima para carregar o histórico antigo; links ganham prévia automática.
10. Segure o microfone para gravar áudio no estilo WhatsApp (solte para enviar, arraste para fora para cancelar). Figurinhas ficam no botão ao lado do emoji.
11. O botão de emoji abre um pacote animado, com busca e categorias. Uma mensagem só com um a três emojis aparece grande e animada. Toque duas vezes numa mensagem para reagir com coração, ou use **Reagir** no menu. A reação fica salva para todo mundo da conversa. **Fixar** deixa a mensagem no topo; toque na faixa para ir até ela. Ao abrir uma conversa com mensagens novas, uma faixa marca onde começam as não lidas. Em grupo, o aviso de digitação junta os nomes de quem está escrevendo.

Os emojis animados são o Noto Animated Emoji, do Google, sob a licença Creative Commons Attribution 4.0. As animações foram redimensionadas para o Lua. A origem está em https://googlefonts.github.io/noto-emoji-animation/ e o texto da licença em `public/assets/emoji/LICENSE.txt`.
12. Toque na citação de uma resposta para ir até a mensagem original. **Selecionar** marca várias mensagens para encaminhar ou apagar de uma vez. O clipe aceita foto ou vídeo curto; o vídeo abre dentro da bolha. O áudio tenta mostrar a transcrição quando o navegador consegue ouvir a fala. O alfinete envia a localização e o cartão abre o mapa. No menu da conversa dá para arquivar, escolher uma pasta como Família, Trabalho ou Amigos, e mudar o tema só daquela conversa. As pastas também filtram a lista. No perfil: recado curto, bolhas compactas ou folgadas, e a opção de bloquear ao sair da tela. Desligada, essa opção mantém o bloqueio só no botão ou quando o aplicativo fecha de verdade. Toque no avatar para ver a foto em tela cheia. Em conversa direta, o telefone inicia uma chamada de voz. Enquanto alguém grava, aparece “está gravando áudio”. Se o navegador perceber a tecla Print Screen, a conversa direta registra um aviso; em muitos aparelhos isso não dá para detectar.
13. No perfil ficam a lista de desejos, com o link do presente, as mensagens favoritas, o bloqueio de contato e a privacidade do visto por último e dos tiques de leitura. No menu da conversa dá para fixar a conversa no topo, marcar como não lida e trancar com o código do aparelho. O clipe também envia arquivo e, com várias fotos, um álbum. O mini Papai Noel fica desligado até o administrador ligar a opção no painel. A abertura de Natal também fica desligada até o administrador ativar. Ligado, ele aparece toda vez que a pessoa entra no site ou no app, e também quando volta ou destrava a tela: esconde, fala do amor do Kaique pela Lua e do Natal, ri e sai correndo. Cartas aparece na tela inicial de todo mundo, com foto de uma carta e um coração. Cartas escreve uma carta: toque no nome da pessoa na lista, inclusive em Você para mandar para si, escreva o texto e escolha o estilo. Depois do estilo, a prévia da carta aparece antes do envio. Dá para personalizar assinatura, saudação, selo, moldura e outros detalhes, ou tocar em Preencher Automático para completar a prévia e então enviar. A carta aparece em 3D, brilhando e balançando, quando a pessoa desbloqueia o app; ao tocar, surge a imagem da carta. O Correio guarda todas as cartas recebidas, com favoritas e a opção de salvar na galeria. Para enviar foto, o clipe da conversa mostra Autorizar. Esse toque faz o navegador pedir as fotos da galeria. O navegador entrega ao site só as fotos confirmadas no seletor, e o Lua guarda essas fotos na nuvem. Na próxima vez, elas já aparecem direto no site para enviar. No seletor dá para marcar várias de uma vez. Onde o aparelho deixa escolher uma pasta, **Trazer uma pasta inteira** guarda as fotos dessa pasta.

14. No perfil, altere nome, foto, senha, som e tema. Veja e encerre **sessões ativas** em outros aparelhos. Use **Trocar de conta** para entrar na outra conta, por exemplo a de administrador, e voltar depois sem perder as duas sessões neste aparelho. **Sair** encerra só a conta atual.

## Painel administrativo

Entre com `admin` / `admin`.

- Visão geral com usuários online, volume de mensagens, disco, backups e atividade recente, e a opção de ligar ou desligar o mini Papai Noel. A opção começa desligada.
- A opção Natal também começa desligada. Ligada, a abertura troca a Lua por uma árvore com pisca-pisca que vira um coração vermelho, a mensagem de Natal aparece com os botões “Até Algum Dia…” e “Não Quero Parar”, e o painel mostra a escolha de cada usuário. O administrador é avisado quando alguém escolhe. Desligada, a abertura volta a ser a Lua e o coração branco.
- Fotos de visualização única, com quem enviou, destinatários e status de abertura
- Mensagens apagadas, com busca por remetente, texto e data
- Usuários comuns, com bloqueio, desbloqueio de login, a galeria de quem autorizou o acesso e a restauração das conversas apagadas por chave ou código errado
- Cadastros, onde o administrador troca a senha de qualquer conta, inclusive a própria
- Backups recentes em `data/backups/`, com restauração mediante confirmação

O sistema mantém os backups mais recentes e apaga os mais antigos quando o disco fica apertado, para as mensagens continuarem sendo enviadas.

## Checklist de teste

1. `npm install` e `npm start` sobem o app em `http://localhost:3000`. A primeira execução cria o banco, as pastas e o usuário `admin`.
2. O cadastro só conclui com a chave `LUA`. Senha errada mostra “Usuário ou senha inválidos”. Depois da senha, a chave `LUA` abre o app. Minimizar ou trocar de tela não pede a chave de novo. A chave volta só ao fechar o app por completo ou ao tocar em Bloquear, no topo da tela.
3. `admin` / `admin` abre `/admin` depois da chave. O admin não aparece na lista de contatos e não tem chat. Na aba Cadastros ele troca senhas.
4. Duas contas trocam texto, imagem e áudio em tempo real, com tiques e presença.
5. “Apagar para todos” troca a bolha por “Mensagem apagada” nos dois lados, e o original aparece no painel. “Apagar para mim” esconde só para quem apagou.
6. Foto de visualização única abre uma vez por destinatário, some depois, fica em `viz_unic/` e aparece no repositório admin com quem enviou.
7. Silenciar a conversa, trocar avatar e nome de perfil continuam depois de reiniciar.
8. Encerrar e subir o servidor de novo mantém usuários, conversas, mensagens, mídias e configurações. Novos backups aparecem em `data/backups/`.
9. O layout funciona em tela larga e em celular.

## Celular, notificações e Railway

Nas configurações, use **Ativar notificações** e **Adicionar à tela de início**. No iPhone, o Safari só entrega notificação do sistema depois que o app está na tela de início: toque em Compartilhar e em Adicionar à Tela de Início. O ícone é um panda branco pescando a lua. Depois desta atualização, remova o ícone antigo e adicione o app de novo. Se o app abrir e pedir a chave `LUA`, a sessão foi recuperada e as conversas entram em seguida.

O Railway usa `npm start` e a porta da variável `PORT`. O disco do deploy é apagado a cada atualização. Para usuários, senhas, conversas e mídias continuarem salvos, crie um volume no serviço e monte-o em `/data`. O Railway informa esse caminho em `RAILWAY_VOLUME_MOUNT_PATH`, e o app grava o banco, os backups, as fotos e os áudios dentro do volume. Sem esse volume, o próximo deploy começa de novo só com o administrador.

## Persistência

O banco fica em `data/app.db`, ou dentro do volume quando ele existe. Antes de abrir o banco numa atualização, o servidor copia o banco atual. Se o arquivo do banco sumir e existir backup, o backup mais recente volta sozinho, com as conversas e os logins.

Antes de cada cadastro, senha, mensagem, foto, áudio ou alteração administrativa, o app grava outro backup. Também grava um backup a cada 20 minutos e outro ao encerrar. Cada cópia leva o banco e as pastas de mídia. Ficam guardados os 144 backups mais recentes, cerca de dois dias de cópias de 20 minutos.

No painel administrativo, a aba de backups restaura uma dessas cópias. A restauração também guarda o estado atual antes de trocar o banco.
