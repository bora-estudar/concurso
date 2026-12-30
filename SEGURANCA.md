# Segurança e acesso

**Nenhum computador do grupo aceita conexão dos outros.** O site é uma página estática; as questões e respostas ficam num repositório privado no GitHub. Celulares e computadores só fazem conexões de saída.

    celular ou PC ──> página (GitHub Pages, código público, sem questões)
          └────────> repositório privado concurso-dados (questões e respostas)

## Por que não as outras opções

| | Página + repositório privado (escolhida) | Um computador servindo por Tailscale | Cada computador roda o seu e sincroniza |
|---|---|---|---|
| Computador que recebe conexão | nenhum | o que hospeda | nenhum com GitHub; todos se for direto entre eles |
| Código do grupo rodando fora do navegador | nenhum | no que hospeda | em todos |
| Se o computador desligar | nada muda | ninguém estuda | cada um segue com a última cópia |
| Celular | só o navegador | aplicativo Tailscale ligado | não atende |
| Linux e Windows | igual | hospedar bem isolado é mais simples no Linux | instalação em cada um |
| Custo | grátis | grátis até 6 usuários | grátis |

Se um dia o Tailscale for necessário: a política inicial libera tudo entre todos os aparelhos, então o primeiro passo é trocá-la por uma regra que libere aos amigos só a porta do serviço. O serviço rodaria sem acesso à pasta pessoal, e `tailscale serve` informaria quem é cada pessoa.

## O que cada um alcança

| Quem | Alcança | O que impede ir além |
|---|---|---|
| Amigo usando o site | questões e respostas do grupo | o navegador isola a página do aparelho; a chave só vale para um repositório |
| Celular ou conta de um amigo invadidos | ler, alterar ou apagar questões e respostas de todos, até a chave ser cancelada | não há caminho para os computadores dos outros; o histórico e a cópia semanal permitem restaurar |
| Questão maliciosa | aparecer como texto estranho | o texto nunca vira HTML; formato conferido; a política da página proíbe script de fora e conexões que não sejam ao GitHub |
| Código malicioso aprovado por engano | as chaves do site, portanto só o repositório de dados | o código roda no navegador, não no sistema |
| Agente de IA isolado | a pasta do código | ver abaixo |

**Limites que ficam:** todos os membros podem alterar os dados uns dos outros, porque o plano gratuito não oferece proteção de ramo em repositório privado. O histórico normalmente mostra a conta que fez cada envio, mas quem tem a chave de outra pessoa grava como ela. A conta dona da organização é a mais sensível: use verificação em duas etapas.

## Agentes de IA

Uma sessão comum de agente roda como o usuário do computador e alcança tudo que ele alcança: outros projetos, chaves e contas abertas. O CLAUDE.md é só instrução, não barreira. **O que impõe limite é o sistema**, por meio do `srt`, da Anthropic, com as regras de `agente.json`:

- **Pastas:** só a do código. O resto de `/home`, a pasta `dados/` e as chaves não aparecem.
- **Rede:** só a Anthropic. GitHub, rede local, Tailscale e Docker ficam fora.
- **Credenciais:** um login próprio do Claude em `~/.claude-concurso` e nenhum do GitHub. O agente faz commit local, mas não consegue enviar.
- **As próprias regras:** `agente.json`, `.claude/` e a configuração e os hooks do Git são somente leitura.

A mudança chega aos outros só depois que uma pessoa lê o que mudou e envia, **fora** do isolamento. Não rode código novo do agente fora dele antes dessa leitura.

    git log -p origin/main..main
    git push

O `srt` ainda é uma prévia. Sessões abertas por outros programas, como o T3 Code, **não** passam por ele: use o comando abaixo no terminal. Para classificar ou revisar questões com IA, use uma tarefa separada, sem ferramentas, que receba o texto e devolva o resultado.

**Debian:** precisa de `bubblewrap`, `socat` e `ripgrep`. **Windows:** os amigos não precisam de agente. Se alguém quiser, rode no WSL2, com o projeto dentro do WSL e as mesmas regras; no WSL, acrescente `/mnt` à lista negada (já está) para esconder os discos do Windows.

## Passos que dependem de decisão

Nada disto foi feito.

### Agente isolado (uma vez)

    npm install -g --prefix ~/.local @anthropic-ai/sandbox-runtime
    mkdir -p ~/.claude-concurso /tmp/claude /var/tmp/concurso-srt

Para usar, na pasta do projeto:

    mkdir -p /tmp/claude /var/tmp/concurso-srt
    CLAUDE_CONFIG_DIR=~/.claude-concurso TMPDIR=/var/tmp/concurso-srt \
      ~/.local/bin/srt --settings agente.json claude

### Publicação

1. Criar uma organização gratuita no GitHub, exclusiva deste projeto. Ela é necessária: chaves restritas a um repositório não funcionam para colaborador de repositório pessoal.
2. Na organização: permissão básica "No permission"; verificação em duas etapas obrigatória; chaves clássicas bloqueadas; chaves restritas com aprovação do dono.
3. Criar `concurso-dados`, **privado**, com o conteúdo de `dados/`, no ramo `main`, e desligar o Actions nele. Convidar os três amigos como membros, com permissão Write só nele.
4. Em `docs/dados.js`, trocar `DEFINIR-ORGANIZACAO` pelo nome da organização.
5. Criar `concurso`, **público** (exigência do Pages gratuito), só com o código. Só o dono envia; os amigos sugerem por pull request. Ativar uma regra em `main` contra apagar e reescrever o histórico. O nome e o e-mail gravados nos commits ficam públicos; se não quiser, use o e-mail privado do GitHub e recrie os commits antes do primeiro envio.
6. Ligar o Pages em `main`, pasta `/docs`.
7. Testar com duas contas antes de avisar o grupo.

### Entrada de cada pessoa

1. Aceitar o convite da organização.
2. Abrir este endereço, com o nome da organização no lugar de `ORG`:
   `https://github.com/settings/personal-access-tokens/new?name=concurso&target_name=ORG&contents=write&expires_in=130`
3. Em "Repository access", escolher "Only select repositories" e só `concurso-dados`. Gerar a chave, esperar a aprovação do dono e colar no site. A chave é como uma senha: não envie a ninguém.

Perdeu o celular? Apague a chave em Settings > Developer settings e crie outra.

### Cópia de segurança

Uma vez por semana, no computador de alguém. Cada execução cria um arquivo novo e completo, então uma cópia ruim não substitui a anterior:

    git clone --mirror URL-DO-CONCURSO-DADOS /tmp/copia-concurso
    git -C /tmp/copia-concurso bundle create ~/copia-concurso-$(date +%F).bundle --all
    gio trash /tmp/copia-concurso

## Fontes conferidas em 30/12/2026

[Planos do GitHub](https://docs.github.com/en/get-started/learning-about-github/githubs-plans) · [Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) · [chaves restritas](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens) · [regras de ramo](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets) · [limites da API](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api) · [preços do Tailscale](https://tailscale.com/pricing) · [regras de acesso do Tailscale](https://tailscale.com/docs/features/access-control/acls) · [isolamento do Claude Code](https://code.claude.com/docs/en/sandbox-environments)
