# Manuale utente di Maddy

Maddy è un editor Markdown velocissimo. Apre i file in un attimo, li mostra come una pagina finita, li fa modificare a blocchi oppure come testo semplice, e non cambia mai le parti del file che non hai toccato.

Su macOS leggi **Cmd** dove il manuale dice **Ctrl**.

## Indice

1. Per iniziare
2. I tre modi di lavorare
3. L'editor Visual
4. L'editor Code
5. Immagini
6. Collegamenti tra documenti
7. Tabelle
8. Cerca e sostituisci
9. Outline e schede
10. Modalità di scrittura
11. Appunti
12. Quando un file cambia sul disco
13. Modalità presentazione
14. Esportazione
15. Comandi, scorciatoie e impostazioni

## 1. Per iniziare

- **Nuovo documento**: `Ctrl+N`. **Apri**: `Ctrl+O`, oppure trascina un file `.md` sulla finestra. **Salva**: `Ctrl+S`; **Salva con nome**: `Ctrl+Shift+S`.
- Puoi aprire più file insieme, ognuno in una scheda. `Ctrl+Tab` e `Ctrl+Shift+Tab` cambiano scheda, `Ctrl+W` chiude quella corrente.
- I file che apri partono in **Anteprima** (sola lettura). Passa a un editor per modificarli.
- I documenti senza titolo vengono conservati come bozze: se chiudi l'app per errore, tornano al prossimo avvio.
- Il piè di pagina mostra righe, parole, caratteri, token e tempo di lettura, e la dimensione della selezione. Il link **Markdown Guide** apre un riepilogo della sintassi.

## 2. I tre modi di lavorare

Il secondo gruppo di pulsanti nella barra in alto li alterna:

| Pulsante | Modo | A cosa serve |
| --- | --- | --- |
| Occhio | **Anteprima** | Leggere. Non si può cambiare nulla per sbaglio. |
| Matita | **Visual editor** | Modificare un documento che sembra la pagina finita. |
| `</>` | **Code editor** | Modificare direttamente il testo Markdown. |

`Ctrl+E` alterna tra Anteprima e l'ultimo editor usato. Il pulsante con la freccia in basso esporta il documento (vedi Esportazione).

## 3. L'editor Visual

Il documento è disegnato come nell'Anteprima, diviso in **blocchi**: un paragrafo, un titolo, una lista, una tabella, un blocco di codice e così via.

- **Doppio clic** su un blocco per modificarlo. Conferma con `Ctrl+Invio`, con **Fatto** o cliccando altrove; `Esc` annulla.
- Passa il mouse su un blocco per vedere i pulsanti laterali: **+** aggiunge un blocco sotto (paragrafo, titoli, liste, attività, citazione, tabella, codice, diagramma Mermaid, formula, immagine, HTML, linea), **−** lo elimina, **↑** e **↓** lo spostano.
- I blocchi di testo si aprono in **testo ricco**: grassetto, corsivo, barrato, codice, link, titoli, liste e citazioni, con una piccola barra e le scorciatoie solite.
- Le **tabelle** si aprono come griglia: scrivi nelle celle, aggiungi o elimini righe e colonne, imposta l'allineamento.
- **HTML, diagrammi Mermaid, formule, codice e definizioni** si aprono come testo sorgente con anteprima dal vivo sotto.
- Il **front matter** (l'intestazione YAML tra due righe `---`) si apre come modulo di campi. I campi con più valori usano un valore per riga. I campi annidati e i valori su più righe (ad esempio `author:` con chiavi rientrate sotto, o un testo scritto con `|`) compaiono come area di testo rientrata sotto il campo: modificali mantenendo il rientro; il pulsante **⋮** la aggiunge o la toglie. *Modifica come sorgente* passa al testo semplice.
- Il testo che la modifica ricca non saprebbe riprodurre fedelmente (per esempio HTML in linea o note a piè di pagina) si apre come Markdown sorgente pulito, così il significato non cambia mai.
- Clicca la casella di un'attività per spuntarla senza aprire il blocco.
- Le scorciatoie di formattazione (come `Ctrl+B`) funzionano con il focus sui blocchi o dentro un blocco in modifica, non nei campi del front matter né nei riquadri sorgente.
- La ricerca evidenzia le occorrenze nei blocchi; la **modalità Focus** attenua tutti i blocchi tranne quello attivo; la **modalità Typewriter** tiene il blocco attivo a metà schermo.
- I comandi di formattazione della palette funzionano anche nel Visual: con un blocco aperto agiscono sulla selezione, altrimenti sul blocco selezionato.

La promessa è questa: **solo il blocco che modifichi viene riscritto** nel file. Tutto il resto resta identico byte per byte, compresi commenti, link a riferimento e HTML grezzo. Un blocco modificato viene scritto nello stile standard di Maddy (per esempio elenchi puntati con `-`).

## 4. L'editor Code

Markdown semplice con evidenziazione della sintassi.

- **Barra di formattazione** (sopra l'editor) e scorciatoie: grassetto `Ctrl+B`, corsivo `Ctrl+I`, barrato `Ctrl+Shift+X`, codice `Ctrl+Shift+M`, link `Ctrl+K`, immagine `Ctrl+Shift+I`, titoli `Ctrl+1`/`2`/`3`, elenco puntato `Ctrl+L`, numerato `Ctrl+Shift+7`, attività `Ctrl+Shift+L`, citazione `Ctrl+Shift+9`, blocco di codice `Ctrl+Shift+K`. I comandi cambiano solo il testo selezionato.
- **Riduzione**: comprimi titoli e blocchi con le frecce nel margine.
- **Cursori multipli**: `Ctrl+clic`, `Alt+trascina` per un rettangolo, `Ctrl+D` per la prossima occorrenza della parola selezionata.
- Il **controllo ortografico** si attiva nelle Impostazioni, con una lingua a scelta.
- La **vista divisa** (`Ctrl+\`) mostra editor e anteprima affiancati con scorrimento sincronizzato.

## 5. Immagini

- Le immagini locali si trovano **rispetto al file aperto**: `![Logo](assets/logo.png)`, `./img.png`, `../condivise/img.png` funzionano tutte, anche in HTML grezzo (`<img src="...">`) e dentro le tabelle HTML.
- **Incolla** uno screenshot o **trascina** file immagine nell'editor: Maddy li salva accanto al documento, in una cartella `assets` (configurabile nelle Impostazioni), e scrive il link relativo.
- Ridimensiona un'immagine con i comandi della palette *Larghezza immagine 25%*, *Larghezza immagine 50%*, *Larghezza immagine 75%* e *Immagine: dimensione originale*. Nell'editor Code il cursore deve essere sulla riga dell'immagine; nel Visual seleziona prima il blocco che contiene l'immagine (viene ridimensionata la prima del blocco). Gli altri attributi restano. Nell'anteprima affiancata puoi anche trascinare la maniglia sull'immagine.
- La maniglia all'angolo di un'immagine la ridimensiona anche dall'Anteprima (Maddy passa al Visual editor per applicare la modifica).
- *Elimina allegati non usati…* (palette) elenca le immagini della cartella degli allegati che questo documento non cita mai; scegli quali eliminare e conferma. Altri documenti potrebbero usare gli stessi file, quindi controlla prima di confermare.
- Clicca un'immagine nell'Anteprima per ingrandirla; scorri o trascina per spostarti.
- Se un file manca compare un segnaposto; il documento si apre comunque.

## 6. Collegamenti tra documenti

Un link a un altro file Markdown, come `[Capitolo 2](capitolo2.md)` o `[Setup](docs/setup.md#install)`, apre quel file in una scheda e scorre al titolo dopo il `#`. Usa `Alt+Sinistra` e `Alt+Destra` per tornare indietro e avanti. I link web si aprono nel browser.

## 7. Tabelle

- Inserisci una tabella dalla palette (*Inserisci tabella*), dalla barra o con il pulsante **+** del Visual editor.
- Gli altri comandi (*Inserisci riga sopra/sotto*, *Inserisci colonna a sinistra/destra*, *Elimina riga*, *Elimina colonna*, *Allinea colonna a sinistra*, *Centra colonna*, *Allinea colonna a destra*, *Formatta tabella*) compaiono nella palette solo quando una tabella è selezionata: nell'editor Code metti il cursore dentro la tabella; nel Visual clicca una volta sul blocco tabella. Nel Visual agiscono sull'intera tabella: righe e colonne si aggiungono o tolgono in fondo e l'allineamento vale per tutte le colonne.
- Nell'editor Code, `Tab` e `Shift+Tab` passano da una cella all'altra; `Tab` nell'ultima cella aggiunge una riga.
- Per lavorare cella per cella nel Visual, doppio clic sulla tabella per aprire l'editor a griglia descritto sopra.
- Le tabelle HTML non vengono mai modificate.

## 8. Cerca e sostituisci

`Ctrl+F` porta il cursore nella casella di ricerca in alto e evidenzia le occorrenze; `F3` / `Shift+F3` (o `Ctrl+G` / `Ctrl+Shift+G`) vanno alla successiva o alla precedente. `Ctrl+H` mostra il campo di sostituzione, con *sostituisci* e *sostituisci tutto*. Il contatore indica quante occorrenze ci sono.

## 9. Outline e schede

L'outline (pulsante nel gruppo a destra della barra) elenca i titoli; clicca per saltarci. Una piccola **minimappa** sul bordo mostra dove sono i titoli in un documento lungo, con puntini per tabelle, codice o diagrammi e immagini. Larghezza della pagina, dimensione del carattere e tema chiaro o scuro della pagina si regolano dallo stesso gruppo di pulsanti.

## 10. Modalità di scrittura

- **Focus** (`Ctrl+Shift+D`): attenua tutto tranne la parte che stai scrivendo.
- **Typewriter** (`Ctrl+Shift+T`): la riga che scrivi resta al centro in verticale.
- **Zen** (`Ctrl+Shift+J`): nasconde barre e pannelli; `Esc` o la stessa scorciatoia per tornare.
- **Schermo intero**: `F11`.

## 11. Appunti

- Copia il documento o la selezione come **Markdown**, **HTML** o **testo semplice** dalla palette.
- **Incolla intelligente**: il testo ricco copiato da un browser, da Word o da Google Docs diventa Markdown pulito; le celle copiate da un foglio di calcolo diventano una tabella. Incollando dentro un blocco di codice, o testo semplice che sembra già codice, non cambia nulla.

## 12. Quando un file cambia sul disco

Se un altro programma modifica o elimina un file aperto, Maddy se ne accorge:

- Se non avevi modifiche non salvate, il documento si ricarica da solo.
- Se le avevi, una finestra ti lascia **ricaricare**, **tenere la tua versione** o **salvare con nome**, e **Mostra differenze** visualizza cosa è cambiato riga per riga.
- Salvare sopra un file cambiato nel frattempo chiede sempre conferma.

## 13. Modalità presentazione

`F5` trasforma il documento in diapositive, divise alle righe `---` (o ai titoli H1/H2 se non ce ne sono). Frecce (o `Spazio`, `PagSu`/`PagGiù`) per spostarti, `Home` e `Fine` per la prima e l'ultima diapositiva, `T` per cambiare tema (scuro, chiaro, alto contrasto), `N` per mostrare le note del relatore, `X` per cambiare transizione (dissolvenza, scorrimento, nessuna), `Esc` per uscire. Le note si scrivono nel documento come commento HTML dentro la diapositiva: `<!-- notes: ricorda il budget -->`; il pubblico non le vede.

## 14. Esportazione

Dal pulsante di esportazione o dalla palette: **PDF** (`Ctrl+Shift+E`), **HTML** e **PNG**. Le immagini locali sono incorporate, quindi il risultato si condivide come file unico.

## 15. Comandi, scorciatoie e impostazioni

- **Tavolozza comandi** (la palette): `Ctrl+Shift+P`, oppure l'icona del comando nel gruppo a destra della barra in alto. Scrivi qualche lettera di ciò che vuoi fare (nella lingua dell'app), muoviti con le frecce e premi `Invio`. La palette elenca solo i comandi eseguibili in quel momento: per esempio i comandi di formattazione e di tabella richiedono un editor e un documento modificabile, quindi non compaiono in Anteprima né nella guida, e quelli di tabella richiedono una tabella selezionata.
- **Scorciatoie**: Impostazioni, *Scorciatoie* permette di cambiare qualsiasi combinazione di tasti.
- **Impostazioni** (icona ingranaggio): lingua, caratteri e dimensioni, larghezza pagina, **tema colori**, salvataggio automatico, cartella delle immagini, lingua del controllo ortografico, minimappa dell'outline e altro.
- **Temi colori (skin)**: Impostazioni → Generale → *Tema colori* cambia l'aspetto di tutta l'app. Scuri: *Default*, *Graphite*, *Ocean*, *Forest*, *Ember*, *Rose*, *Amethyst*; chiari: *Silver*, *Lavender*, *Sky*, *Mint*, *Prism*. La scelta viene ricordata; l'interruttore chiaro/scuro dell'anteprima (tema della pagina) è separato e si adatta al tema.
- **Info** (icona *i*): versione, autore, controllo aggiornamenti e questo manuale.
- **Controllo aggiornamenti**: in Info, clicca *Controlla aggiornamenti*. Maddy chiede a GitHub l'ultima release pubblicata solo quando clicchi (all'avvio non controlla nulla) e ti dice se sei aggiornato, se esiste una versione nuova (con un pulsante che apre la sua pagina), se non è ancora stata pubblicata nessuna release o se GitHub non è raggiungibile.
- **Installare gli aggiornamenti**: quando esiste una versione nuova e questa copia di Maddy può installarla, Info e l'avviso in basso mostrano **Installa e riavvia**. Maddy scarica la nuova versione dalla sua release su GitHub, ne controlla la firma digitale, la installa e si riavvia da solo; le modifiche non salvate tornano dalle bozze di recupero. Se l'installazione non è possibile (ad esempio su Linux fuori dall'AppImage) il pulsante *Aggiorna* apre invece la pagina della release. Non viene scaricato nulla finché non clicchi.

## Da sapere

- Maddy non cambia mai le parti di un file che non hai modificato e chiede conferma prima di sovrascrivere.
- Le immagini locali vengono aperte solo per i documenti che apri, un file alla volta.
- Se qualcosa non sembra giusto, controlla che il Visual non stia mostrando un blocco come sorgente di proposito: è il modo in cui Maddy protegge il significato del tuo testo.
