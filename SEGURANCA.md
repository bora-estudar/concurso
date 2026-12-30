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
| Questão maliciosa | aparecer como texto estranho | o texto nunca vira HTML; formato conferido; a política da página proíbe script de fora e conexões que não sejam ao GitHub; fórmula não cria link nem carrega nada; figura só entra se for WebP parado, de até 100 KB, e SVG não é aceito porque pode conter código |
| Código malicioso aprovado por engano | as chaves do site, portanto só o repositório de dados | o código roda no navegador, não no sistema |
| Agente de IA isolado | a pasta do código | ver abaixo |

**Limites que ficam:** todos os membros podem alterar os dados uns dos outros, porque o plano gratuito não oferece proteção de ramo em repositório privado. O histórico normalmente mostra a conta que fez cada envio, mas quem tem a chave de outra pessoa grava como ela. A verificação em duas etapas não é exigida dos amigos: basta a senha de um deles vazar para alguém ler, alterar ou apagar questões e respostas pela conta dele, o que não abre caminho para os computadores nem para o código do site. A conta dona da organização é a mais sensível e precisa das duas etapas.

## Agentes de IA

Uma sessão comum de agente roda como o usuário do computador e alcança tudo que ele alcança: outros projetos, chaves e contas abertas. O CLAUDE.md é só instrução, não barreira. **O que impõe limite é o sistema**, por meio do `srt`, da Anthropic, com as regras de `agente.json`:

- **Pastas:** só a do código. O resto de `/home`, a pasta `dados/` e as chaves não aparecem.
- **Rede:** só a Anthropic. GitHub, rede local, Tailscale e Docker ficam fora.
- **Credenciais:** um login próprio do Claude em `~/.claude-concurso` e nenhum do GitHub. O agente faz commit local, mas não consegue enviar.
- **As próprias regras:** `agente.json`, `.claude/` e a configuração e os hooks do Git são somente leitura.

A mudança chega aos outros só depois que uma pessoa lê o que mudou e envia, **fora** do isolamento. Não rode código novo do agente fora dele antes dessa leitura.

O agente pode gravar na pasta `.git` do projeto e, com isso, falsear o que o Git mostra ali. Por isso, leia e envie por uma cópia que ele não alcança, criada uma vez (quem fez a primeira publicação, em "Publicação", já a tem):

    git clone --no-checkout https://github.com/bora-estudar/concurso.git ~/concurso-revisao

A cada envio, de dentro de `~/concurso-revisao`, com o caminho do projeto no lugar de `PROJETO`:

    git fetch origin && git fetch --no-tags PROJETO main
    LESS=FX git log --reverse -p -m --text --no-color --format='%h %an <%ae> | %cn <%ce>%n%B' origin/main..FETCH_HEAD

Aparece cada commit, do mais antigo ao mais novo: identidade, mensagem inteira e o que mudou. Leia todos até o fim (`q` sai), porque o histórico inteiro fica público, até o arquivo que um commit inclui e o seguinte apaga. A identidade deve ser só `bora-estudar`. Se estiver tudo certo:

    git push origin FETCH_HEAD:refs/heads/main

Vai exatamente o que foi lido, mesmo que o agente mude algo nesse meio-tempo. As fórmulas usam o KaTeX, uma biblioteca pronta em `docs/katex/`, que não dá para revisar lendo. Quando um commit mexer nela, confira se é igual à publicada pelos autores; só pode aparecer a linha `LICENSE.md`:

    d=$(mktemp -d) &&
    curl -s https://registry.npmjs.org/katex/-/katex-0.19.6.tgz | tar xz -C "$d" &&
    git archive FETCH_HEAD docs/katex | tar x -C "$d" &&
    diff -r "$d/docs/katex" "$d/package/dist" | grep -v "^Only in $d/package"

`--text` mostra arquivos marcados como binários, e `LESS=FX` com `--no-color` impede que códigos de cor escondam texto.

O `srt` ainda é uma prévia e declara precisar do Node.js 22.12 ou mais novo (versão 0.0.84). Sessões abertas por outros programas, como o T3 Code, **não** passam por ele: use o comando abaixo no terminal. Para classificar ou revisar questões com IA, use uma tarefa separada, sem ferramentas, que receba o texto e devolva o resultado.

**Debian:** precisa de `bubblewrap`, `socat` e `ripgrep`. **Windows:** os amigos não precisam de agente. Se alguém quiser, rode no WSL2, com o projeto dentro do WSL e as mesmas regras; no WSL, acrescente `/mnt` à lista negada (já está) para esconder os discos do Windows.

## Passos de instalação

### Agente isolado (uma vez)

    npm install -g --prefix ~/.local @anthropic-ai/sandbox-runtime
    mkdir -p ~/.claude-concurso /tmp/claude /var/tmp/concurso-srt

Para usar, na pasta do projeto:

    mkdir -p /tmp/claude /var/tmp/concurso-srt
    CLAUDE_CONFIG_DIR=~/.claude-concurso TMPDIR=/var/tmp/concurso-srt \
      ~/.local/bin/srt --settings agente.json claude

### Publicação

A organização `bora-estudar` é exclusiva deste projeto. Ela é necessária: chaves restritas a um repositório não funcionam para colaborador de repositório pessoal.

1. Na organização: permissão básica "No permission"; em "Authentication security", "Require two-factor authentication" desmarcada (só a conta dona precisa ter duas etapas, ligadas na própria conta); chaves clássicas bloqueadas; chaves restritas com aprovação do dono; em "Member privileges", tudo desmarcado em "Repository creation".
2. `concurso-dados`, **privado**: enviar só as questões, no ramo `main` de `dados/`, e desligar o Actions. As respostas da versão local são testes e ficam neste computador; o site começa do zero. Na pasta do projeto, confira o que vai:

       git -C dados log -m --format= --name-only main | sort -u

   É a lista de todos os arquivos do histórico: só podem aparecer `.gitattributes`, `.gitignore` e nomes em `questoes/` e `figuras/`. Se houver algo em `progresso/`, não envie. Se estiver tudo certo:

       git -C dados push https://github.com/bora-estudar/concurso-dados.git main

   Não use `--mirror` nem `--all`: iriam junto referências internas de outros programas.
3. `concurso`, **público** (exigência do Pages gratuito): enviar só o código. Na primeira vez, com o repositório ainda vazio e o caminho completo do projeto no lugar de `PROJETO`:

       git clone --no-checkout https://github.com/bora-estudar/concurso.git ~/concurso-revisao &&
       cd ~/concurso-revisao &&
       git fetch --no-tags PROJETO main &&
       LESS=FX git log --reverse -p -m --text --no-color --format='%h %an <%ae> | %cn <%ce>%n%B' FETCH_HEAD

   Leia como em "Agentes de IA". Se estiver tudo certo:

       git push origin FETCH_HEAD:refs/heads/main

   Daí em diante, valem os comandos de "Agentes de IA". Só o dono envia; os amigos sugerem por pull request. Em Settings > Rules > Rulesets, ativar uma regra para `main` com "Restrict deletions" e "Block force pushes", contra apagar e reescrever o histórico.
4. Ligar o Pages em `main`, pasta `/docs`. O site fica em https://bora-estudar.github.io/concurso/. Depois, em "Member privileges", desmarcar "Pages creation": todos os sites da organização têm o mesmo endereço de base e dividem o armazenamento do navegador, então a página de um membro poderia ler as chaves guardadas por este site.
5. Convidar os amigos como membros (o convite vence em 7 dias; se passar, envie outro), com permissão Write só em `concurso-dados`, e testar com duas contas antes de avisar o grupo.

**O que fica público:** o código, o histórico e a conta de quem envia. Os commits usam a identidade da organização, mas a página "Activity" do repositório e a API do GitHub mostram qual conta fez cada push. Quem abre um pull request também aparece, com o nome e o e-mail gravados nos commits dele.

### Entrada de cada pessoa

Mande a cada um o link do passo a passo, https://bora-estudar.github.io/concurso/#chave, que cobre estas etapas na ordem:

1. Criar a conta no GitHub.
2. Aceitar o convite, que chega por e-mail e vence em 7 dias.
3. Criar a chave e colar no site.

A verificação em duas etapas é opcional, mas recomendada: https://github.com/settings/security.

A chave vale 130 dias, só para `concurso-dados`, e o dono precisa aprová-la em Settings > Personal access tokens > Pending requests.

Perdeu o celular? Apague a chave em Settings > Developer settings e crie outra.

### Cópia de segurança

Uma vez por semana, no computador de alguém. Cada execução baixa tudo de novo e cria um arquivo completo, então uma cópia ruim não substitui a anterior; se algum passo falhar, nenhum arquivo é criado:

    pasta=$(mktemp -d) &&
    git clone --mirror https://github.com/bora-estudar/concurso-dados.git "$pasta/dados" &&
    git -C "$pasta/dados" bundle create ~/copia-concurso-$(date +%F-%H%M).bundle --all &&
    echo "Cópia pronta"

A pasta temporária fica em `/tmp` e some quando o computador reinicia. Para recuperar: `git clone -b main ARQUIVO.bundle`.

## Fontes conferidas em 30/12/2026

[Planos do GitHub](https://docs.github.com/en/get-started/learning-about-github/githubs-plans) · [Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) · [chaves restritas](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens) · [criação de repositórios](https://docs.github.com/en/organizations/managing-organization-settings/restricting-repository-creation-in-your-organization) · [publicação de Pages](https://docs.github.com/en/organizations/managing-organization-settings/managing-the-publication-of-github-pages-sites-for-your-organization) · [regras de ramo](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets) · [limites da API](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api) · [preços do Tailscale](https://tailscale.com/pricing) · [regras de acesso do Tailscale](https://tailscale.com/docs/features/access-control/acls) · [isolamento do Claude Code](https://code.claude.com/docs/en/sandbox-environments)
