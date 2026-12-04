# Meu Dinheiro: como publicar e usar

## Publicar no GitHub Pages (uma vez, ~5 min)
1. Entre em github.com e toque em **+ > New repository**.
2. Nome: `meu-dinheiro`. Marque **Public** (necessário no plano grátis do Pages). Crie.
3. Toque em **uploading an existing file** e envie TODOS os arquivos desta pasta
   (index.html, style.css, app.js, logic.js, db.js, sw.js, manifest.webmanifest e a pasta icons).
   Dica: é mais fácil fazer isso pelo computador. Depois **Commit changes**.
4. Vá em **Settings > Pages**. Em *Branch* escolha `main` e `/ (root)`. Salve.
5. Aguarde 1 a 2 minutos. O endereço será `https://SEU-USUARIO.github.io/meu-dinheiro/`.

## Instalar no iPhone
1. Abra o endereço no **Safari** (precisa ser o Safari).
2. Toque em **Compartilhar** (quadrado com seta) > **Adicionar à Tela de Início**.
3. Abra sempre pelo ícone novo. Funciona sem internet.

## Backup (importante)
Os dados ficam só neste iPhone. Em **Mais > Backup e restauração > Salvar backup agora**,
escolha **Salvar em Arquivos** (iCloud Drive). O app avisa quando passar de 7 dias sem backup.
Para restaurar (ou passar para outro celular): **Restaurar de um arquivo**.

## Atualizar o app no futuro
Substitua os arquivos no repositório. Seus dados não são afetados, pois ficam no celular.
Se um arquivo mudar, troque também `VERSION` no começo do `sw.js` para o iPhone pegar a versão nova.

## Novidades da versão 1.3 (Fase 4)

- **Digite rápido**: no botão **+**, escreva numa linha e toque em **Preencher**. Exemplos: `gasolina 25`, `uber 18,50 ontem`, `salário 3500 recebi`, `tênis 300 em 3x nubank`, `luz 120 vence dia 25`. O app entende valor, data, entrada/saída, cartão, parcelas e categoria; você confere e toca em Salvar.
- **Metas** (Mais → Metas): reserva, viagem, peça do carro… Com prazo, o app calcula quanto guardar por mês. O dinheiro guardado **continua nas suas contas** (a meta só reserva), então não muda o saldo nem entra como gasto.
- **Avisos do assistente** na tela inicial: previsão de fechar o mês no vermelho, limite do cartão quase no fim, fatura prestes a fechar, categoria gastando acima da sua média, parcelas pesando na renda e metas do mês.
- **Relatórios** (Mais → Relatórios): este mês, mês passado, 3 meses, 6 meses ou o ano, com comparação com o período anterior, categorias, forma de pagamento e maiores gastos.
  - **PDF**: toque em *Salvar em PDF* e, na tela de impressão do iPhone, use Compartilhar → Salvar em Arquivos.
  - **Excel (.xlsx)** com 3 abas (Resumo, Por mês, Movimentos) e **CSV**.
- O backup agora também guarda as metas (backups antigos continuam funcionando).

**Para atualizar:** no repositório do GitHub, substitua todos os arquivos pelos deste zip (mantenha a pasta icons). Feche e abra o app duas vezes no iPhone. Seus dados não são apagados. Faça um backup antes.

## Novidades da versão 1.2 (Fase 3)

- **Cartões de crédito** (Mais → Cartões): cadastre limite, dia de fechamento e dia de vencimento.
- **Compra no cartão**: botão **+** → aba **Cartão**. Dá para parcelar (2x, 3x…). A compra **não tira dinheiro da conta na hora**: ela entra na fatura certa (antes ou depois do fechamento).
- **Fatura**: aparece sozinha em **Planejar** como "Fatura <cartão>". Ao pagar, o saldo cai **uma vez só** e o gasto não é contado de novo. Pagamento parcial deixa o restante em aberto. Dá para cancelar um pagamento.
- **Limite disponível** e o que está comprometido nos próximos meses aparecem na tela inicial.
- **Dívidas e parcelas** (Mais → Dívidas): ex.: Embreagem, 8x de R$ 170, 2 já pagas. As parcelas que faltam vão para os meses certos em Planejar; ao pagar (✓) o progresso atualiza.
- O backup agora também guarda cartões e dívidas (backups antigos continuam funcionando).

**Para atualizar:** no repositório do GitHub, substitua todos os arquivos pelos deste zip (mantenha a pasta icons). Feche e abra o app duas vezes no iPhone. Seus dados não são apagados.

## Novidades da versão 1.1 (Fase 2)
- **Planejar** (nova aba): cada mês separado, com entradas previstas x recebidas, despesas fixas, parcelas/séries,
  variáveis, o que falta pagar e o saldo projetado do fim do mês. Navegue pelas setas.
- **Despesas fixas** (Mais > Despesas fixas, ou botão na aba Planejar): internet, faculdade, dízimo, assinaturas, salário...
  Cada uma gera sozinha uma conta *prevista* por mês. Mudar o valor vale só daqui para frente.
- **Valor real ao pagar:** ao tocar no ✓ você informa quanto pagou de verdade; o previsto fica guardado.
- Para atualizar: substitua TODOS os arquivos do repositório por estes. Seus dados no celular não são afetados.
  Depois feche o app por completo e abra de novo (às vezes é preciso abrir duas vezes para pegar a versão nova).
