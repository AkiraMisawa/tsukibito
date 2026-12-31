# tsukibito

A personal agent app that works like the manager of an entertainer (*tsukibito* in Japanese). It runs on your computer, in a window of its own or in the browser.

What it can do:

- Talk with tsukibito in one conversation that goes on from day to day, with a model of your choice. It is saved on your computer, as [One conversation](#one-conversation) describes
- Keep any number of experts. tsukibito hands work to them, or you talk to them directly. Each expert collects knowledge and procedures in its own folder, and tsukibito can search the knowledge of all of them
- Bring experts, repositories and folders together in a project for one goal. Each topic is a thread beside the conversation, on which several experts can work together, and everybody shares a memory and the results. All of it stays on your computer
- Go on talking while the experts work in the background, several at once if you like. What was cut off when the app closed goes on by itself
- Bring back what you have written before with the up key in the message field, also from earlier conversations of the same project, and change it before you send it again. The down key goes back to what you were writing
- See on the left who is working and who needs a decision from you. Hold ⌘ (Ctrl on Windows and Linux) to see the numbers of the first nine entries, and press one to go there. ⌘B (Ctrl+B) closes the list and opens it again, and ⌘. (Ctrl+.) does so with the pane on the right. ⌘D (Ctrl+D) goes to the files that an expert has changed. The settings change these keys, for example if another app has taken them. Drag their edges to change how wide they are. A click on a heading folds the projects or the experts. All requests are in one table to sort, filter and search
- Choose the model and how much it thinks for everything, for an expert or for a single message
- Let experts change code: they work in copies of your repositories, run the tests in a sandbox, show you the difference and open a pull request
- Have a review agent read the pull requests of others and draft comments on their lines. You correct them beside the difference and send them to GitHub as your review
- Let experts start by themselves, at set times or when a batch has written its results, and tell you when they are done or have a question
- Speak instead of typing. The voice becomes text on your computer, with the technical terms of your experts written right, as [Voice input](#voice-input) describes
- Attach images, PDFs and text files with the button, by dropping them or by pasting. The experts who work on your message get them too, and open only the pages of a long file that they need. Excel and Word files are not supported yet
- Use internal and external tools through MCP servers. You decide what it may do without asking, as [Permissions](#permissions) describes
- Open public web pages for current information. You decide about them in the same way
- Use web pages in a browser beside the conversation, also internal ones and those behind a sign-in, as [Browser](#browser) describes. This takes the desktop app
- Sort, filter and add up tables of numbers in replies, and copy cells into mails and spreadsheets. They are shown with [ex-grid](https://github.com/exgrid/ex-grid)
- Read code in replies and in files in the colours of its language, and copy it with one click
- Turn messages into tasks and plan them between the meetings of your calendar, without a model. Tell tsukibito what has come up or is done, and it changes them. Experts do the tasks in their field and write the reply for you to check and send
- Draw line charts with ExChart, which is part of ex-grid. The model names an address with CSV or JSON data, such as a year of exchange rates, and the app reads it after asking you. The numbers don't pass through the model, so they cost no tokens and stay as they are. Data read in the last 10 minutes is used again, and the chart shows when it was read
- Show what was spent per expert, conversation, model and day, and how much of it was work that started by itself. Records begin with this version and stay when you delete a conversation
- Switch the UI between English and Japanese

## Getting started

### Desktop app

For Windows, for Macs with an Apple chip and for Linux on x86-64. It needs no other programs. In PowerShell on Windows:

```powershell
$url = 'https://github.com/AkiraMisawa/tsukibito/releases/latest/download'; irm "$url/install.ps1" | iex
```

In the terminal on a Mac or on Linux:

```sh
url=https://github.com/AkiraMisawa/tsukibito/releases/latest/download; curl -fsSL $url/install.sh | sh -s $url
```

This installs the latest [release](https://github.com/AkiraMisawa/tsukibito/releases) for you alone, without administrator rights, and opens it. The app takes about 600 MB, on Linux 800 MB.

- **Closing the window** doesn't end the app, so experts go on working and can notify you. Its icon in the notification area of Windows and Linux or in the menu bar of a Mac opens the window again and ends the app.
- **At login** the app starts without its window. Turn this off in the settings.
- **Updates**: every four hours, the app looks for another build and offers it in the menu of the icon. Without a network, it tries again soon. The command above does the same. The app closes for it, starts again and goes on with its work.
- **Removing it**: on Windows, use the list of apps in the settings of Windows. On a Mac, quit the app and move it from `~/Applications` to the bin. On Linux, quit it and delete the files below. Your data stays, see [further down](#where-things-are-kept).

The builds are not signed. The commands work anyway, but Windows warns about a zip file that you download in the browser, and macOS refuses to open the app in it.

On Linux:

- **Without `curl`**, write `wget -qO-` instead of `curl -fsSL`.
- **Ubuntu** 23.10 and later ask for the password of an administrator the first time. They allow a sandbox only to programs that they know, and the app doesn't start without one, because it also shows [web pages](#browser). The command writes a rule for that into `/etc/apparmor.d/`. If the app no longer starts after an upgrade of Ubuntu, run the command again.
- **GNOME** shows the icon only with an [extension](https://extensions.gnome.org/extension/615/appindicator-support/), which Ubuntu has from the start. Without it, open the app again from the list of apps, and end it there with a right click.
- **The sign-in to GitHub** is kept in a keyring, such as GNOME Keyring or KDE Wallet. Most desktops have one.
- **Commands of experts** run in a sandbox if you install [`bubblewrap`](#changing-code).

```sh
# Removes the app from Linux
rm -rf ~/.local/share/tsukibito ~/.local/share/applications/tsukibito.desktop ~/.config/autostart/tsukibito.desktop
sudo rm -f "/etc/apparmor.d/tsukibito-$(id -u)"
```

### From the source

You need Node.js 22.19 or later.

```sh
npm install
npm start
```

This runs the app in the terminal, for the browser at <http://localhost:4321>. `npm run desktop` shows it in its own window instead.

### Models

Go to **Settings**, and sign in to GitHub, set up Azure OpenAI or switch on Claude. You can use all of them side by side.

- **GitHub Copilot**: offers the models of your plan and uses its quota. You can sign in with several accounts and choose the one to use. The sign-in of the GitHub CLI (`gh`) is not used. If the app says that there is no secure place to keep the sign-in, run `npm run login` in a terminal instead.
- **Azure OpenAI**: needs no GitHub account and doesn't use the Copilot quota. Put the API key in the environment variable `AZURE_OPENAI_API_KEY`, or copy `.env.example` to `.env` and write it there. For the desktop app, that file is `~/.tsukibito/.env`. Then restart.
- **Claude**: only when you run the app from the source, because its terms don't say that others may hand it out. It runs with the [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview), the engine of Claude Code. Switch it on in the settings, then run `npm run login:claude` in a terminal to use your Claude plan. To pay by use instead, name the environment variable that holds an API key in `claude.apiKeyEnv`. The app doesn't touch the sign-in and the settings of a Claude Code that you use elsewhere, and doesn't use the connectors of your account. Claude Code tells the model the email address of the account, and has no setting against that.

You can change the model in the middle of a conversation, but not between Claude and the others, because they keep conversations in different ways.

## One conversation

What you say to tsukibito outside of projects is one conversation, and the app opens it where it ended. A line shows where a day begins, and **Show earlier** brings back what was said before, one day at a time.

The model gets only what was said today, so a long conversation costs no more than a short one. With the first message of a day it hears how the last one ended, and it looks up the rest when it needs it. The same happens when you write after a pause of half an hour or more in a long conversation, because the provider then charges all of it in full again. On the screen, nothing changes. For something else within a day, choose **New topic** above the conversation. From then on, the model no longer gets what is above.

You don't have to look for the right project first. tsukibito knows which ones there are, and has the work done in the one that it belongs to, with the rules, the files and the repositories there. If it is in doubt, it asks you. The conversation names the project, and the answer comes back to it.

What experts answer overnight is waiting for you where the conversation is now. In the "…" menu you can move a day or a topic to a project, or delete it.

### Results

Ask for a report, a table, slides, a diagram or a page, and it is kept as a file, also outside of projects. A card in the conversation opens it beside, where you read it, rewrite it, bring back an earlier version or hand it over, as [in a project](#projects). In a later conversation you go on with it: "add a column to the table of yesterday". It stays when you delete the conversation.

**Results** lists what all conversations have made, in your projects and outside of them, newest first. Choose a kind or a project, or search by name, conversation or expert.

Outside of projects, tsukibito and all experts can read these results. Those of a project stay with the project.

### See something without looking for it

Say what you want to see, such as "Show me the thing about the pears" or "What have I spent this month? Show me". It opens beside the conversation: a file, a request, a task, a note of an expert, or a page of the app such as the usage, the week or the plan of a day. You can work there as on its own page, go back, and close it with Esc.

If you can have meant something else, that stands above it, and a click changes to it at no cost. A card in the conversation keeps what was shown, to open it again. When you only ask about something, you get the answer and at most such a card, and nothing opens by itself.

Then go on with "Why does this one differ?" What is open stands above the message field and goes along with your message, so that "this" means it. Select a row or some words to mean only these, or take it out with ×. Only its name and what you have selected are sent, and tsukibito reads the rest if it needs it.

### The morning brief

Each day begins with a message from tsukibito: what waits for your decision, whether time is missing for your tasks, what experts have finished while you were away, and what is planned for today. The app puts it together from what it knows, so it costs no tokens.

You can deal with it right there: answer a question, put off the task that makes room for the rest, or open the message that an expert has written for you to send. Or just answer in your own words, because tsukibito knows what the brief has said. The plan of today and of the next working day stands beside it.

At 8:30 on working days, a notification says that the brief is there, if the app is running and may notify you. The settings under **Tasks** have the time and what the brief is about.

### The look back over a week

**Look back** shows what has come of a week: what experts and you have finished, what is left and why, and how the automatic work ran. Go back week by week, or choose a single project. This costs no tokens either. On the first working day of a week, the morning brief sums up the one before.

**Copy for a report** puts the week on the clipboard as a text for a mail or a report. Or ask tsukibito, such as "What happened to what Kim asked me for last week?"

## Experts

An expert takes care of one kind of work. It is a folder of plain Markdown files.

```
experts/
  stock/
    EXPERT.md               profile and settings
    knowledge/index.md      index of the knowledge, of which the expert always sees the first 8,000 characters
    knowledge/apple.md      confirmed facts, one file per thing
    skills/count/SKILL.md   a procedure: when to use it and how it goes
```

An example of `EXPERT.md`:

```markdown
---
name: Stock keeper
description: The stock of the warehouses, and why counts don't match
folders: [stock-batch]
mcpServers: [files]
---

There are two warehouses, east and west. The count of a month is final on the 2nd of the next one.
```

| Setting | Meaning | When omitted |
| --- | --- | --- |
| `name` | Name in the UI | Required |
| `description` | The work it takes. tsukibito reads this to choose an expert | Required |
| `translations` | `name` and `description` in other languages. See below | None |
| `folders` | Names of folders it needs, such as code and result files. See below | Only its own folder |
| `repositories` | Addresses of the Git repositories whose code it may change. See "Changing code" | None |
| `mcpServers` | MCP servers it uses | All of them |
| `sites` | Sites it opens, such as `wiki.example.com` or `*.example.com`. That alone allows nothing. See "Permissions" | None |
| `model` | Recommended model, such as `azure/gpt-5` or `claude/opus` | The one of the conversation that asks |
| `effort` | Recommended effort, which is how much the model thinks: `none`, `minimal`, `low`, `medium`, `high`, `xhigh` or `max` | `defaultEffort` in the settings |

`EXPERT.md` can be shared, so it only names the folders. Each user says where they are, on the page of the expert or in the settings, and the expert reads no others:

```json
"experts": {
  "stock": { "folders": { "stock-batch": "~/work/stock-batch" }, "model": "azure/gpt-5" }
}
```

If those who share an expert use the app in different languages, write its name and description in English and add the others:

```yaml
translations:
  ja:
    name: ...
    description: ...
```

If a folder is in the same place for everybody, such as a network drive, `folders` in `EXPERT.md` can have its path instead of a name. Then one click on the page of the expert allows it.

There are three ways to **create** an expert:

- Choose "Create an expert" and describe the work. tsukibito shows a draft and saves it if you agree
- Accept tsukibito's offer after it has finished work that no expert covers. It may also suggest an existing expert that is close enough to take the work on
- Write the folder yourself. It appears in the list without a restart

There are two ways to **ask** an expert. Tell tsukibito, and it chooses one that fits. Or open the expert and ask directly. Either way each request is a conversation of its own, listed under the expert with its title, state, date and conclusion.

tsukibito knows the latest requests. If you ask for more about one of them, it goes on with that one, and otherwise it begins a new one. Say so if you want it the other way, or if a request should use a certain model or think more: "have Stock look into this in a thread of its own, with Opus and high effort". You can say the same to an expert while it works on something. The new request then stands on its own, and its answer appears in both places.

The experts work in the background. You can go on with tsukibito meanwhile, or leave the conversation, and each answer appears there as the expert has written it. tsukibito replies to it only if it still has something to do with it, such as combining two answers, which saves tokens. Of long answers it gets only the beginning and the end, and reads the rest when it needs it. You always see all of it. Pressing **Stop** in the conversation with tsukibito doesn't stop the experts: stop one in its own conversation, or tell tsukibito to.

Three requests are in progress at once, and the others wait in line. **Settings > Experts > Requests at the same time** changes that. When the app ends, the work stops, and it goes on by itself when you start the app again. Nothing goes on while the computer sleeps.

When something is for you to decide, tsukibito or an expert asks with a card. It has the choices, what follows from each, which one is recommended and why. The last choice is a field for an answer of your own, and what you write elsewhere never counts as the answer. From a table you take any number of rows. The card holds nothing up and stays until you answer, so you can **Ask before deciding**, go on with something else, or close the app.

**Reply** beside a name, or **Quote and reply** on words that you have marked, answers just that. A reply to an expert goes straight to it without a call of tsukibito's model, and its answer appears below. tsukibito hears of both when you write to it the next time.

For small questions tsukibito looks into the knowledge of all experts and past conversations itself, which costs fewer tokens than asking. It only reads the knowledge. Work that no expert covers it does itself: in your conversation with it, or as a request in the background if it takes long or you ask for that.

An expert writes down what took work to find out and what only people know, such as which file holds which figure. What one look into a file shows stays out. The index of the knowledge is sent with every request, so before it gets too long, the expert is told to make room in it.

An expert can write only to its own `knowledge/` and `skills/`, and asks before it does. The exceptions are code, what a project keeps, and [results](#results).

Below a reply you see which knowledge and skills were read for it, with the face of the expert they belong to. If an expert has written something down, it says so there, and you can undo it. Both come from what the app has seen the model do, so they use no tokens. Whether what was read mattered for the answer, the app can't know.

On Windows, its folder can't be moved or deleted while Claude works in it, and for up to 6 minutes after.

Experts keep knowledge about your work. If it may not stay in `~/.tsukibito/experts`, choose another folder in the settings.

## Projects

An expert takes care of a kind of work for years. A project has one goal, can need several experts for it, and ends. Choose **Create a project**, and give it a name. Everything else can follow later:

| Setting | Meaning | When omitted |
| --- | --- | --- |
| Goal | What is true once it is done | tsukibito doesn't know what the work is for |
| Rules | What everybody who works on it has to keep to | None |
| Experts | Those that tsukibito may ask | All of them |
| Repositories | Those whose code may be changed in it. See "Changing code" | Only those of each expert |
| Folders and files | What may be read in it, where it is on your computer | Only those of each expert |
| Model and effort of tsukibito | For its new conversations with you | As in the settings |
| Model and effort of requests | For its requests and automatic work. An expert with its own keeps it | As in the settings |
| Notifications | What you hear of while you look at something else: of tsukibito, and of all requests, those that need you, or none | All, once the browser may show them |

Then ask for what you need. tsukibito makes a thread for each topic. The threads stand beside the conversation: first those that need you, then results that you haven't seen and pull requests that are open. Each says in one line how it stands and who works on it, and links to the files and pull requests that it has made. For work of several steps, the line names the current one, such as *Compare the totals (2/5)*, and the thread shows them all where the expert has named them. While you read elsewhere in the thread, the current one stands above the input, and a click on it leads to the list. Click on a thread to read along, to answer its question, or to add something. What you are through with you put away with ✓. It comes back when there is something new. **…** beside it gives a thread another title, marks it as done, or deletes it. The title of an open thread changes with a click on it. The light bulb beside the field suggests one, for which a model gets what the thread is about.

The expert that fits is in charge of a thread. Where it needs what others know, it asks other experts of the project and goes on with their answers, all in the same thread. If no expert fits, tsukibito is in charge itself, with the folders and repositories of the project. So a project also works before you have any expert. You can put someone else in charge above the thread. They take over the steps, the conversation so far and an open question, and hear of all that with the next message.

Has a conversation grown into a project? **Move…** above it takes it into a new project or one that exists, together with its threads, or out again.

Under **Files** is what the project keeps and what it reads:

- **Files**: what the experts have made for you or for each other, and what you have added. Each result is also a card in the conversation, and a click opens it beside the conversation, or over the whole width. The app shows text, code with numbered lines, Markdown, CSV and Excel files and web pages, and saves a copy of anything else. A button copies what is open as it is shown, for example for a mail. The experts also read the PDFs and pictures among them, a PDF only as far as they need it.
- **Memory**: short notes that every later request gets to know of, such as what you have decided. tsukibito and the experts write them by themselves, and you can ask for one ("remember that ..."). Conversations that are open hear of a new or changed note with your next message.

Drop files or folders anywhere on the tab to use them where they are, or on **Put in a copy** to copy them. You can also press **Add**:

- **Use it where it is**: the app reads the folder or the file at its place, such as the results of a batch on a network drive. Nothing is copied, and what changes there counts at once. A click opens it, to look at. Folders are always used this way.
- **Put in a copy**: the file stays in the project when the original is gone or changes. The same content is kept once, and another one with the same name is a new version. If the original changes later, the list says so and reads it again when you want.

The desktop app knows where a dropped file is. A browser doesn't tell it: there every dropped file is copied, you write the path to use something where it is, and the list doesn't hear of changes in the original of a dropped copy.

What you attach to a message is open to all conversations of the project, so you can go on with it in another one without attaching it again. It is at the end of the list under **From your messages**, with the conversation that it came with. It goes away with that conversation, unless you press **Keep in the project** there or beside its name in the message. A file that usually holds secrets, such as `.env`, stays in its conversation.

At the beginning, the experts get the names of the 10 newest files and search for older ones when they need them. **Pin** the file that everybody should always know of, with its button or by dragging it to the top. Above the pins stand the **Rules** of the project, which everybody keeps to. You can change them there or in the settings.

Below the files stands how much room the project takes. A click shows what for, and deletes what the files held before if you need the room. **Largest first** shows which files take the most.

When something is written anew, the version before stays. Choose an earlier one above the text to read it or to bring it back, and **What changed** to see what differs from the version before. This also works for the memory.

You can correct a text yourself where you read it: point at a paragraph, a list or a table and press **Rewrite**, or press it above the text for all of it. That uses no tokens, and the experts go on from your version.

Or let somebody else do it. While a file is open, the message field offers it with a **＋**, or what you have selected in it: words, or cells of a table or a spreadsheet. Press the **＋** to add it to your message, and the **×** to take it out again. For a whole paragraph there is **Add to message**, beside **Rewrite**. Nothing else goes along by itself. Your message goes straight to the expert who has written the file.

A spreadsheet is an Excel file, which the experts write with its formulas. Beside the conversation you work in it as in Excel. The app saves each change right away, and all of them are one new version for as long as the file stays open. If somebody else saves the file meanwhile, you choose between the two. **What changed** lists the cells, rows and columns. If a file from Excel has something that the app doesn't know, such as pivot tables or macros, a line above it says so. Once you or an expert change the file, only the version before still has that.

An expert can fill a sheet from a file with data, such as a CSV that a batch writes every day. The numbers go from that file into the sheet without a model, so also a large one costs next to no tokens. Above the spreadsheet you read which file the sheet comes from, and whether it has changed since:

- **Read again** fills the sheet with what the file has now.
- **Read another file** fills it from another one, such as that of the next day.

Neither needs an expert or uses tokens. Each time is a new version, and **What changed** shows the difference. The other sheets keep their formulas and what you have typed there. What you have typed in the sheet with the data is replaced, but the version before still has it. A copy of one of your files among the results can be read again in the same way.

A report shows tables and charts straight from such files. The expert writes only the words and the name of the file, for example `![HPL and RTPL](gaps.xlsx?sheet=Daily&x=Day&y=HPL,RTPL)`, and the app draws what the file holds now. So after **Read again**, which is also there above the report, its tables and charts have the new numbers without a model. The words don't follow by themselves: a line says that they are older, and **Have the text updated** prepares a message to the expert. You can write such lines yourself, too: without anything behind the name of the file it is a table, `x` and `y` name columns, `by` splits the rows into lines, and `bars`, `points` and `extremes` change how the chart looks. `![The nightly run](night.diagram)` shows a diagram, as you have chosen it for others.

To see how a system fits together, ask for a diagram. The expert writes only what is in it: the stages, the parts, what goes from one to the next, and the way that matters most. The app draws it, so it costs few tokens, and no box or line has to be moved by hand. Above it, you choose how it looks, without a model: one look **For work** and one **To show others**, each with or without explanations, technology and small charts from files of the project, with lines only, the main way in colour, or a colour for each stage. **Hand over** and the copy button give it as a picture.

To change a diagram, point at what you mean: press a part, an arrow or the name of a stage, or pull a frame around several parts. They go into the message field, also from several diagrams, and it offers parts of the same name in the others. Then say what should change, such as "make these shorter" or "call it risk results". A small model gets only the lines in question, not the conversation, so that takes a few hundred tokens. A line above the message field says what it has changed, and undoes all of it with one click. What it can't do with these lines goes to the expert, like any other message.

If you want every diagram as you have chosen it for one, press **From now on, too** above it, or say so: "no explanations, from now on, too". The app remembers nothing by itself. In the settings, you see how diagrams look for work and to show others, and can write what you want in them, such as "at most ten parts" (`diagramsForWork`, `diagramsToShow`, `diagramWishes`).

To try something out, ask for a page: a web page with buttons, sliders or charts that an expert writes for one question. It runs beside the conversation, and everything it needs is in its file. It reaches neither the app nor any other address, so it can't pass on what it shows. If a script fails, or the page needs something from outside, a line below it says so. Mark some words in it and add them to your message to have it changed. For the limits to hold, a browser has to be as new as Chrome or Edge 152. The desktop app always is.

Ask for slides when you have to convince others. The expert writes only what they say, as a text: a heading for each slide, a few points, and the names of the files whose tables, charts and diagrams belong there. The app places it all, so that nothing overlaps, and says so when a slide holds too much. Point at a part of a slide to rewrite it or to add it to a message. **Present** shows the slides on the whole screen: the arrow keys go on and back, and **Notes** shows what you want to say.

To give a result to somebody who doesn't have the app, press **Hand over**. A text in Markdown becomes a Word file, in which others can go on with its texts, tables and charts, or a page that every browser opens, with its charts as pictures. Slides become a PowerPoint file, in which they look as they do here and everything can be changed, or a PDF. A CSV becomes an Excel file with the same values, and a diagram a picture. None of this costs tokens. Save it, or put it into a shared folder. The settings name that folder (`handOverFolder`). They can also name a template for PowerPoint and one for Word, such as those of your company (`templates`): the files then have its layouts, colours, fonts, headers and footers.

The experts write to a project, and results outside of projects, without asking you, because others go on with them. Nothing else is written without a question, and the page says who wrote what, and in which request. Look into the memory from time to time, as you would with the notes of a colleague: a wrong one misleads everybody who works on the project. Under **Memory** in the settings of a project you rewrite or delete a note, which spends no tokens, or tell tsukibito in words what is wrong. There you also see about how many tokens the project adds to each conversation and request.

A project is a folder in `~/.tsukibito/projects`, which you can also edit by hand:

```
projects/
  move-the-stock/
    PROJECT.md              what you have said about it
    memory/limits.md        notes, one file per thing
    files/count.csv         results
    .versions/              what was there before
```

Under **Automatic work** are the requests that start by themselves in this project, at set times or when a batch has written its results. Set them up there, or ask for one in the conversation.

All projects share the limit of requests in progress. The top of the page shows how many there are, and what this project has used in this month. The **Usage** page of tsukibito compares the projects. The settings of a project show its months in detail: what each conversation has cost, how much came from the cache, and what came out of it.

A request goes on only in its own project. Outside of projects you can refer to any of them. If you do so in another project, tsukibito makes a new request with what matters from it, so that the rules of one project don't get into another.

When the usage limit of your provider breaks off a reply, the reply goes on by itself once the limit is over, also after you have restarted the app. A Claude plan says when that is. Otherwise the app tries again after a minute, and then less and less often. The conversation shows the time of the next try, and you can try at once or give up. The settings of a project can turn this off.

In the settings of a project you can pause it: what is in progress breaks off, nothing starts by itself, and everything goes on from there when you resume it. What automatic work has missed in the meantime is not made up for. When a project is done, archive it: it then leaves the list on the left, keeps everything, and can be restored. Deleting a project deletes its conversations, its memory and its results, but none of your own folders and repositories. If a conversation gets no reply any more, **Restart** in the same place starts tsukibito anew in this project. The conversations stay, and a reply in progress goes on.

## Tasks

What others ask you for goes under **Tasks**. Only what you give to an expert, or talk about with tsukibito, uses a model. The rest costs no tokens.

Paste a message from a chat or a mail anywhere on the page, or write a line such as "Send Kim the report by Thursday". The app finds who asked and until when, marks where in the message it has read that, and adds the task once you agree. If the message doesn't say clearly when something is due, the app asks you instead of guessing.

The plan puts your tasks into the time between your meetings, those that are due first at first. What you don't get done moves on by itself. If a deadline can't be met in any order, the app says how much time is missing, already before you add the task. To do something on a certain day, open the task and choose the day, or drag it there in the calendar.

To let the plan know your meetings, add your calendar below the week in **Calendar**, with its address in the iCal format. For a Google calendar, open it on a computer: **Settings**, then your calendar, then **Integrate calendar**, then **Secret address in iCal format**. Whoever knows this address can read the calendar, so the app keeps it in `~/.tsukibito/calendars` and never shows it again. Some companies switch this address off. The app reads a calendar again every five minutes.

Your working hours, the break, and the time that stays free every day for sudden requests are in the settings.

### Talking about tasks

Tell tsukibito in any conversation what has changed: "The prices are done", "The table for Kim has to wait until Thursday", or "What is left for today?". It knows your open tasks, the meetings and the plan, and adds, changes, finishes or deletes tasks. The app still calculates the plan itself. If several tasks could be meant, tsukibito asks you which one.

The conversation shows each change, what was there before, and when the plan now begins with the task. **Undo** takes it back, as long as the task hasn't changed again since. If you put a task off beyond its due date, the due date moves along, and you can copy a message that asks for more time.

### Tasks that experts do

If a task fits the field of an expert, the app offers that this expert does it, when you add the task and later in the list. It finds the expert by the words in its name, its description, the index of its knowledge and the requests it has done, which costs no tokens. To give a task to another expert, open the task.

The expert gets the title and the message, and writes the reply to whoever asked. Then the task is under **To check**: read the reply, change what you like, and **Copy and finish** puts it into the clipboard and finishes the task. The app never sends anything. As soon as the expert is done, the plan holds only 15 minutes for checking.

An expert asks before it begins. In the settings of the expert you can let it begin as soon as you add a task in its field, or give it none. This holds on one computer only. What experts begin by themselves may use 300,000 tokens per day, which you can change in the settings under **Tasks**. After that, and while all automatic work is stopped, they ask first again.

## Your own repository

The app can keep your settings, your own experts, your standards and your glossary in a Git repository of yours. They then have a history, and they are the same on each of your computers. Create a private repository for them, which can stay empty. With the [GitHub CLI](https://cli.github.com):

```sh
gh repo create tsukibito-settings --private
```

Git alone can't create a repository on GitHub. Without the GitHub CLI, open the page that does it, where name and visibility are already filled in, and confirm:

```sh
open "https://github.com/new?name=tsukibito-settings&visibility=private"      # macOS
start "https://github.com/new?name=tsukibito-settings&visibility=private"     # Windows, in PowerShell
```

Then enter its address in **Settings > General** on each computer, such as `https://github.com/my-name/tsukibito-settings`. That is all:

- The app saves what changes every few minutes to the branch `tsukibito`, and takes in what your other computers saved there.
- The main branch only changes when you merge that branch. The app opens a pull request for it, which also gets what is saved until you merge, and the settings page leads there. If you close it, the next one comes with the next change.
- Only `config.json`, `glossary.json`, and the experts and standards in `~/.tsukibito` are saved. Projects, tasks, calendars, conversations and sign-ins stay on the computer.
- If a computer already has other settings or experts, those in the repository count. The app moves the ones of the computer to `~/.tsukibito/replaced`.
- To keep an expert on one computer only, say so in its tab **Settings**. An expert that is a Git repository itself is never saved.
- The settings are the same everywhere, so write paths that start with `~` where you can.
- The app saves no settings with a password or a key in them. Write `${env:NAME}` instead, as described in "MCP servers".

## Sharing experts

Several people can use the same experts from another Git repository. If you already have one, enter its address in **Settings > Experts**, such as `https://github.com/my-company/experts`. That is all: the app fetches it and lists its experts below your own.

If there is none yet, create it once like your own one, and enter its address in the settings. Knowledge about your work belongs in a private repository of your company:

```sh
gh repo create my-company/experts --private
open "https://github.com/new?owner=my-company&name=experts&visibility=private"      # macOS, without the GitHub CLI
start "https://github.com/new?owner=my-company&name=experts&visibility=private"     # Windows, without the GitHub CLI
```

The repository can stay empty at first.

- Every folder in the repository that has an `EXPERT.md` is an expert. The app ignores the others.
- If you hand out the app, your build can name the repository, so that nobody has to enter it. See "[Handing out the desktop app](#handing-out-the-desktop-app)". Those who run the app from its source set the environment variable `TSUKIBITO_EXPERTS` instead. `"sharing": { "repository": "" }` in the settings file turns shared experts off.
- The app keeps a copy in `~/.tsukibito/shared` and takes in changes of others every few minutes. You can switch that off and update on request.
- An expert that you create belongs to you alone. If it has the same folder name as a shared one, yours counts.
- What a shared expert notes while it works for you stays on your computer, too.

To share one of your experts, or what a shared one has noted, open its tab **Settings** and choose **Choose what to share…**. You see every file, with a hint where something looks personal. The app then opens a pull request with the files that you chose:

- Further files go into the same pull request while it is open.
- Everybody who can read the repository sees the files right away. Their experts get them once somebody has merged the pull request. The app never does.
- Once it is merged, the version of the others comes in, with their corrections. Your own expert is then the shared one, and its old folder is in `~/.tsukibito/replaced`. Files that you didn't share stay on this computer only, and your own repository no longer has them.
- If the server takes no pull requests from the app, the app pushes a branch and leads you to it.

For both repositories:

- They can be on any Git server. If your company has its own GitHub, put its address in place of `https://github.com` above, and set the environment variable `GH_HOST` to its name before you use `gh`.
- For a repository on github.com, `my-name/tsukibito-settings` is enough in the settings.
- Git signs in as it does in a terminal. Git for Windows opens the browser for that the first time. If the app doesn't find Git, enter its path in the settings.

## Changing code

Name the repositories in `EXPERT.md`, and ask the expert for a change:

```yaml
repositories:
  - https://github.com/acme/pricer.git
  - git@github.com:acme/analytics.git
```

You need [Git](https://git-scm.com), with a sign-in for these addresses. The app asks before it downloads a repository for the first time.

1. For each request, the expert gets a copy of the latest commit. It never touches a clone of yours, so you can go on working there
2. Before it changes code, it names what has to hold for the work to count as done, such as that the prices of other trades stay the same, and how it will verify that. It doesn't wait for you. You can add to the list in the conversation at any time, and with a press on a condition rewrite it, drop it, or say how it has to be verified. The expert hears of that while it works, or with your next message. The list says how many conditions are verified, and so do the lists of threads. A press on one shows the evidence: the commands with what they wrote, and pictures of the web app, as the app has kept them itself. Evidence from before the last change of the files doesn't count. Until every condition is verified, the expert can't mark the work as done. If it can't verify one, a card says what is in the way and what it has tried. You can then open the folder or the site that it needs for this request, look yourself, which counts as your evidence, or drop the condition
3. It changes files in the copy and runs commands, such as the tests, without asking you. While it works, a line above the input says how many files and lines have changed. Click it to see the differences beside the conversation as they are written. This uses no tokens. To say something about a line there, press the **+** that appears on it, or pull it over several lines, and write a note. Enter keeps it, and your next message takes all notes along, also without a word of its own. The expert answers each of them below the note: what it has changed, or why not. If you leave a note empty, Enter adds the lines to your message. ⌘D (Ctrl+D) does all this with the keys: the arrows go from line to line, with Shift they take several, **N** goes to the next change, **Enter** begins a note, and **Esc** goes back to the message. Type a number at the top of the pane to go to that change. Mark each file that you have seen, there or on the card in step 4, or press **V** to go on with the next one. Once the expert changes such a file again, its mark is gone, and the pane shows only what is new. A file that has moved shows where it was, and only what is different in it. **Ignore spaces** hides lines in which only spaces, tabs or line ends have changed. Characters that nobody sees, such as one that reverses the order of the text, stand there with their number
4. When it is done, you see which conditions are verified and what came out, with the evidence after a press, what the change does to the architecture, whether it keeps to [your standards](#what-reviews-look-at), and the difference of every file, in the same form as during the work. In the evidence, a table that a command has written is one that you can sort and copy. The app doesn't take the word of the expert for that: it knows what has run since the files changed for the last time. A run in which no test was found, or all were skipped, doesn't count, and neither does a command that ends well whatever the code does, such as `git status`. If something isn't verified, the change goes back to the expert once. If it still isn't then, the question says that first. The conditions that you have dropped and what else nobody has verified stand below. If you allow it, the app pushes a branch and opens a pull request on GitHub, with the sign-in that Git has. Its description lists the conditions, too, with a tick for each that is verified. With **Always allow**, it no longer asks for changes to this repository, unless something in them isn't verified. The conversation shows afterwards what was verified, what the expert says about the architecture and your standards, and which files had conflicts. For other servers it gives you the address to open one, if the server names it
5. If you ask for more in the same request, it goes into the same pull request
6. The app keeps an eye on the pull request, which uses no tokens. When checks fail, someone comments, or it conflicts with what others have merged, a card says so. One click gives the expert the logs and the comments, and it goes on from there. If you write to it instead, it learns that there is something new and can read it
7. To resolve conflicts, the app gets what others have merged, the expert brings both sides together and runs the tests, and you see the result before it goes into the same pull request, unless you always allow that. This takes Git 2.38 or newer
8. Once nothing of that is left, a card asks whether to merge it. If you agree, the app does so as soon as the checks have passed and GitHub allows it, and makes one commit of it. It never merges by itself. If something changes before, such as a new commit or a comment, it asks again. You can also look at it on GitHub first, tell the expert what to change, or merge it yourself. Once all pull requests of a request are merged or closed, the request is done. A merged pull request has a purple icon in the lists, above the input and beside links to it in what agents write

If an expert should begin with all that by itself, switch that on above the input of its request, or tell tsukibito or the expert, who then ask you. It then begins with failed checks, conflicts, and comments of yours and of others who work on the repository. What strangers and programs write and comments that come with an approval still wait for you, and so does every change before it is published, unless you have always allowed that for the repository. If checks fail again after three attempts, the expert waits for you, too. All of this together may use 2,000,000 tokens per day, which you can change in the settings under **Experts**. The button that stops all automatic work stops it as well.

Commands run in the sandbox of the SDK:

| | macOS | Linux | Windows |
| --- | --- | --- | --- |
| Claude | Yes | With `bubblewrap` and `socat` | No |
| GitHub Copilot, Azure OpenAI | Yes | With `bubblewrap` | On recent versions of Windows 11 |

Ubuntu restricts `bubblewrap` until you [allow it](https://code.claude.com/docs/en/sandbox-troubleshooting#apparmor-restriction-stops-bubblewrap). Where the sandbox doesn't work, every command counts as one outside of it.

In the sandbox, commands can write only to the copies of the request and to temporary files. They see neither the data of the app nor your home folder, except for programs and the packages that Go, Cargo, Maven and NuGet have downloaded, and they can't change these. The programs that a repository needs, such as npm, are tried in a sandbox before the work begins. If one has its parts elsewhere in your home folder, commands can read these from then on, but no settings beside them. Claude asks for each site that commands want to reach. With the others, such commands have to leave the sandbox where it can't open single sites.

When a command doesn't work, the expert looks for the cause first and then for another way. If it would end its answer although the sandbox has stopped a command and nothing else has done the work, the app has it go on once.

When something else is missing, an expert can ask for a folder to read, for a site, or to run a command outside of the sandbox, and says why. You allow it for this request, or always for this repository, and the expert goes on. With **Always**, exactly this folder, site or command needs no question there any more. Such a command, for example `npm test`, has all your rights, whatever the expert has written into the tests. Nobody asks you for the places of keys and sign-ins: only the settings below open them. In the automatic mode, what your request needs [goes ahead](#permissions). You are always asked before a command deletes, sends or publishes something out there, and about every command while the review agent looks at code of others. In the other mode, you are asked each time.

The app remembers on this computer what has helped when the sandbox stopped a command: a program whose folder it had to open, another way to write the command, or something you allowed. The next expert who works on the same repository gets it as a hint, together with the model that found it, because what helped once can be a makeshift. A better way takes its place, and it goes away once the usual command works again, or after a month. It still asks you for what needs your permission. You find the list in the same settings, and can have the app forget each of them.

It also remembers how the conditions of a change were verified, once you have let that change through. The next expert gets that before it names its own conditions: first what you have said about how to verify something, to do it like that wherever it fits, and then what has helped most often, as a hint. Nothing that an expert does replaces what you have said. The settings list all of it under **Permissions**, where you can have the app forget it.

If the sandbox stops the same thing again and again, such as starting a server, and one of your experts works on the repository of tsukibito, tsukibito proposes to have that improved, before your first message of a day or a topic. You see the text first. It names no code, file or repository of yours.

It also proposes to look at how the changes to a repository are verified, but only if there is a reason: checks on GitHub fail although the change was verified on your computer, the same command ends in two ways, nobody verifies anything, it takes long, or the repository has got a new part, such as a backend beside a frontend. The app notices that without a model.

If the expert changes a web app, it can also try it in the desktop app. It names the command that starts the server, and then reads the pages, fills in forms and presses buttons in the [browser](#browser) beside the conversation, where you can look on and take over. These pages need no question. The server runs in a sandbox that reaches nothing on the network, and the pages reach only that server, so an app that needs data from elsewhere shows none. On Windows, and on Linux without `bubblewrap`, the server runs outside of the sandbox, and starting it is a question like for any other command. The server ends with the conversation, or 15 minutes after its last use.

The conversation then lists what it has tried, whether that works, and what it has corrected on the way. Press an entry to see the page as it was at that moment, also when the server has long stopped. Where the repository has tests for a browser, the expert keeps the same steps as a test.

**Settings > Permissions** changes what commands can read in your home folder. In the settings file, it looks like this:

```json
"sandbox": { "homeFolder": "all", "open": ["~/.npmrc", "/mnt/results"], "closed": ["~/Documents/private"] }
```

- `homeFolder` is `programs` unless you change it. With `all`, commands see everything but the usual places of keys and sign-ins, such as `.ssh`, `.aws` and `.npmrc`, browser profiles, mail and the data of the app. Fewer commands fail then, but an expert can come across private files. It also reads what others have written, such as comments on a pull request, and those could try to lead it there
- `open` lists folders and files that commands can always read. This is the place for a sign-in that they need, such as `~/.npmrc` for a private package registry
- `closed` lists those that neither commands nor experts read. It counts more than everything that opens them

The review agent works with the code of others, so its commands see only programs, whatever you choose.

The copies are deleted when you delete the conversation.

## Reviewing pull requests

When someone asks you to review a pull request, put its address into **Reviews**, and add what matters to you if you like. The review agent reads the difference, what the author and others say, and as much of the code around it as it needs. It can run commands in a copy, as described above. The app reads the pull request with the sign-in that Git has, also from the GitHub of a company.

The drafts of its comments then stand below the lines that they are about, with a summary at the top. Change or delete them, click the + beside a line to write your own, or ask the agent about its reasons in the conversation on the right.

The page also lists what others have asked you to review, on every GitHub that your experts and earlier reviews work with. One click has the agent look at it. You can switch on that it begins by itself as soon as someone asks you personally. Requests to a team, and those from before, still wait for your click. This holds on one computer only, and may use 500,000 tokens per day, which you can change in the settings under **Experts**.

Nothing goes to GitHub until you send it. Then everything goes as one review under your name: only comments, an approval or a request for changes. GitHub doesn't let you approve your own pull requests.

### What reviews look at

A review answers two sets of rules. When an expert changes code, it keeps to the same ones, and answers your standards before you see the change.

- **Those of the repository.** The agent gets each `REVIEW.md` in or above the folder of a changed file, as the review features of [Claude](https://code.claude.com/docs/en/code-review-customize) and [Copilot](https://docs.github.com/en/copilot/reference/custom-instructions-support) do. It also learns which `AGENTS.md`, `CLAUDE.md`, instructions for Copilot, skills, guidelines and design documents there are. All of this comes from the branch that the pull request is for, not from the pull request.
- **Yours.** Standards say what must hold wherever you work, such as "Missing market data stops with an error". The ones for the architecture and for the code itself are for every repository. For the ones for apps and for quant libraries, choose the repositories. **Change the standards** on the page with the reviews lets you edit them and write more. You can also tell the agent in the conversation what to look at from now on.

What a linter, a type checker or a formatter can check is left to it, because it misses nothing and uses no tokens. The rules differ by language and repository, so the agent learns which of these tools the repository has and how the checks of the pull request ended, and suggests one if there is none. Experts run them before they show you a change. When you ask the agent to look at something that a linter could check, it names the rule, so you can have an expert turn that on instead.

The architecture comes first. The app takes drafts or a change only once the agent has said what the change does to the structure of the code, and has answered every line of your standards with a reason. After new commits it has to do so again. This makes sure that no line is skipped, not that each answer is right. You see the answers above the summary of a review and above the files of a change. None of them goes to GitHub.

Your standards are Markdown files in `~/.tsukibito/standards/`. To share some with your team, put them into the folder `standards/` of the repository with the shared experts:

```markdown
---
name: Quant libraries
repositories:
  - https://github.com/my-company/pricer.git
---

- Missing or invalid market data stops with an error. No default stands in for it.
- Every change of a result is intended, and shown with numbers from before and after.
```

Without `repositories`, a standard is for every repository. If yours has the same file name as one of the team or the app (`architecture`, `code`, `app`, `quant-library`), yours counts.

A pull request has one conversation. After new commits, or when the author asks you again, the agent looks again there. Comments on lines that are gone then stand at the top.

## Model and effort

Work differs in how clever a model it takes and how much the model has to think. You can decide it in three places, and the most exact one counts:

1. For everything, on the settings page
2. For an expert, in its tab **Settings**. Until you choose there, what its `EXPERT.md` recommends counts
3. For one message, below the text box. The conversation goes on with it

tsukibito can raise or lower the effort when it asks an expert, if a task is unusually hard or simple. Automatic work can have an effort of its own too.

If a model doesn't offer the chosen level, it gets the closest one. GitHub Copilot and Claude tell the app which levels a model offers. Azure OpenAI doesn't, so the app offers low, medium and high for reasoning models. Name others in `azure.models`, such as `{ "id": "gpt-5", "efforts": ["low", "high", "xhigh"] }`.

## Voice input

Press the microphone in the message field and speak. Whenever you pause, what you have said appears where the cursor is, while you go on speaking. Enter ends the recording, and you send the text yourself. Esc throws the recording away with its text. The app never saves a recording. Below the message you see which microphone is in use, and can choose another one. An iPhone nearby, which a Mac offers as a microphone, is used only if you choose it or there is no other.

The first time, the app asks whether to switch voice input on. It then fetches the model [Cohere Transcribe 2](https://huggingface.co/handy-computer/cohere-transcribe-2.0-gguf) (1.7 GB, Apache 2.0) once and runs it on your computer, so the voice goes nowhere and costs no tokens. A computer without a graphics card takes about a third as long as you spoke, so at the end you wait only for what came after your last pause. The model takes 1.7 GB of memory while it is in use. Loading it takes longest the first time, above all on a Mac, so the app does that as soon as it has the model. The model is asked to leave out what people say while they think, which works only in part. Windows needs the [Visual C++ Redistributable](https://aka.ms/vs/17/release/vc_redist.x64.exe), which most computers have.

The **glossary** makes technical terms come out right, also in the middle of Japanese:

- The app finds the terms that are frequent in the knowledge of your experts and in the memory of your projects. This takes no model and no tokens.
- A term that comes out in katakana is written as in the glossary if it sounds the same or nearly so. Azure OpenAI also gets the most important 100 terms as hints.
- What is still wrong can be learned, such as *saber* for SABR or *swap shun* for swaption: when you replace it in the text, the app offers to remember it, and puts it right from then on. A term can have several such mistakes, in every language that you speak. In katakana, one is enough for all that sound nearly the same. Below the message you see which words were put right, and can take that back.
- **Settings > Voice input** lists all terms. You can add your own there and remove any of them. They are kept in `~/.tsukibito/glossary.json`.

Everything about it can be written in the settings file, too:

```json
{
  "voice": {
    "transcribe": "here",
    "modelSource": "https://huggingface.example.com"
  }
}
```

- `transcribe` is `here`, `azure` for a deployment of `gpt-transcribe` at Azure OpenAI, or `off` for no microphone. Without it, the microphone asks.
- `modelSource` is a mirror of Hugging Face, or a folder in which you have put the file of the model yourself. The variable `HF_TOKEN` can hold a token for the mirror. The app takes no other file than the one it knows.
- `microphone` is the name of the microphone. Choosing one while you record writes it here.
- `language` is `en` or `ja`, the language that you speak. English words may be in it. Without it, the app takes the language that it is shown in.

## Browser

The desktop app has a browser beside each conversation. Ask tsukibito or an expert to open a page there, or press **Browser** below the message and write an address yourself. It has tabs, and a page that opens another one gets a new tab.

Whoever works in the conversation can read what is open there, follow links, fill in forms and press buttons, and you look on. Below the page stands what is being done. As soon as you press something on that page, it is yours, and the work waits until you give it back.

**Point at a part** above the page, then press what your next message is about, such as a column or a button. The message then says where it is on the page and what it says, so that you only write what you want.

Three things stay up to you:

- **Which sites are read.** The question comes before the model sees anything of a site, also when a link leads to another one. You allow it once, for the request or always. The automatic mode decides about that for you, but not any more once you have signed in to a site in this browser.
- **What changes something.** Pressing a button, writing into a field or pressing a key is a question of its own each time, with the text that would go in. For steps that belong together, there is one question. In the automatic mode, only what can't be undone is, such as sending or deleting.
- **Signing in.** The model asks you to, and sees the page again once you say that you are done. It can't write into the field for a password. The sign-ins hold in all conversations, and are gone when you quit the app.

The browser doesn't download files, and gives pages neither the camera nor your place. For that, **More > Open in the usual browser** takes the page there. A page that only the model has used closes 15 minutes after its last use. What you have opened stays until you close it.

## Automatic work

An expert can start by itself. Tell tsukibito what to do and when, or add it in the tab **Automatic work**. Only what you have agreed to runs, and one button stops all of it. What is in progress then breaks off, and goes on when you resume.

- **At a set time**, on every day or on some days of the week
- **When a file is complete**. The path can contain `*` for a part that changes, such as `~/batch/*/summary.csv`. Best is a file that is written last or that marks the end. A file counts as complete when it hasn't changed for a minute. Only files that are new or have changed since you switched it on count. If a folder on the network doesn't answer, the page says so, and the files that came meanwhile count once it does

Each run is a request of its own in the list of the expert. Reading the folders of the expert needs no answer from you. For everything else, such as web pages, MCP tools and new knowledge, it waits for you as usual. The desktop app notifies you, also while its window is closed. The browser can do so too, as long as the app is open in a tab.

A run stops when it has used its number of tokens. It can go slightly over, because the count arrives after each reply of the model. There is also a limit for the runs per day.

Automatic work needs the app to be running and the computer to be awake. If it misses something, it runs once as soon as it can. Checking the time and the files uses no tokens.

## Changing the app by talk

Most of what you do with buttons, you can also have tsukibito do: "count the pears at half past eight from now on", "put away everything about November", "Friday is off", "make the text larger". It can

- rename requests, put them away and back, mark them as done, and delete them
- switch automatic work on and off, change its time, run it, pause all of it, and change what it does
- change the name, the goal, the rules, the experts, the repositories and the folders of a project, and pause, archive or delete it
- change days off, the model and the effort of an expert, and most settings

It can also do almost everything else that the screens can do: add a standard for reviews, correct a comment of a review before you send it, put someone else in charge of a request, create a project, add a term for voice input. And it can look up what they show, such as "what did November cost?".

The conversation shows each change with what was there before. **Undo** takes it back, as long as the same thing hasn't changed again since. Before tsukibito deletes something, changes rules, or lets a project use another folder or repository, a card shows you what would change. It also does that before it changes a model, an effort or a limit for good. This card comes each time, in the automatic mode, too. It also comes before everything that can't be undone in the conversation.

Permissions, the sandbox, MCP servers, accounts and everything about where your data goes stay with you, in the settings. When something there is needed, the answer has a link to that page. What stays with you as well is what you answer on a card, and what goes to others in your name, such as sending a review. Only what you write to tsukibito leads to a change without a question, never what an expert has answered or a page says.

Whoever works on a request can offer a change that the work needs. An expert that lacks a repository shows a card that adds it to the project, or that moves the request into the project that has it. You press **Allow**, and the work goes on. If you deny it, you can say what to do instead.

## Saving tokens

The app sends short instructions, loads the descriptions of MCP tools and of rarely used tools only when they are needed, summarizes long conversations early and writes long results to files. Each conversation shows about how many tokens it has used and which models replied, also when you leave the choice to Copilot with "Auto". Point at the number, such as 28K, for the exact ones. To see the same of each reply when you point at it, turn on **Settings > Appearance > Usage of each reply**. You can save more:

- Choose **New topic** when something else has nothing to do with what was said before. Until a pause, all of that is sent again with every message
- Allow the sites and tools that you use every day for good, so that no model has to judge them. See "Permissions"
- Give simple experts a small model and a low effort, and only the `mcpServers` they need. See "Model and effort"
- Don't switch models in the middle of a long conversation. The new model can't use the discount for text that was sent before

## Permissions

Before an expert or tsukibito opens a page or runs a tool, the app decides whether you have to be asked. There are two modes, in **Settings > Permissions**:

- **Automatic**, which is the usual one. A model checks each step, and what your request needs goes ahead. A tool that can change something goes ahead only if you have clearly asked for that yourself. The rest is skipped, and you aren't asked. The agent hears why and looks for another way
- **Only what I allow**. You are asked about everything that you haven't allowed, and no model decides

When you are asked, you can allow it once, in the whole conversation, or always. While that is the only question in the conversation, you can also just write your answer, such as "go ahead" or "no". A small model reads what isn't as plain, such as "fine, but tell me when you're through": the question is answered, and tsukibito hears the rest. When you refuse, you can say why or what to do instead, there or on the card, and whoever has asked goes on with that. "Always" takes the button. "Always" holds for every expert, project and automatic work, and stays when you update the app. In both modes, it goes ahead without a question or a check:

| What | Always | In a conversation | Each time |
| --- | --- | --- | --- |
| Pages, by site | Yes | Yes | Yes |
| Sites that are read in the browser beside the conversation | Yes, one by one | Yes | Yes |
| Pressing and writing something there | | | Yes |
| Tools of an MCP server that says they only read | Yes, all of them at once | Yes | Yes |
| Other tools of MCP servers | | Yes | Yes |
| Writing down knowledge and skills | | Yes | Yes |
| Folders that an expert asks for, and sites that commands in the sandbox connect to | Yes, for one repository | Yes | |
| Commands outside of the sandbox | Yes, exactly this one for one repository | | Yes |
| Changes to a repository, as pull requests | Yes, for one repository | | Yes |
| New experts and automatic work, standards for reviews | | | Yes |

If you'd rather be asked each time, for example before a mail is sent, choose the tool in **Settings > Permissions** under **Always ask**, or all tools of its MCP server that don't say they only read. That counts more than everything that you have allowed, and in both modes.

The same page lists all that is always allowed, first what holds everywhere and then by repository, and when it was last used. Take back what you don't need any more, or add a site. `*.example.com` stands for all sites below `example.com`. What you haven't used for 3 months ends by itself, and you can bring it back there.

When experts often open pages of several sites that belong together, the app suggests once to allow them as one, such as `*.example.com`. The question about a page offers that, too.

A shared expert can name what it uses, with `sites` and `mcpServers` in its `EXPERT.md`. That alone allows nothing. Its page shows what you haven't allowed yet, and one click allows it.

An allowed site sees every address that is opened there, and whether a tool only reads is what its server says. So allow only what you trust.

The model of the automatic mode checks pages, tools of MCP servers, commands outside of the sandbox, sites that commands in it want to reach, and folders that experts ask for. It reads what you have written, what tsukibito has passed on to the expert, and the step, but no results of tools, because those could contain orders. It sees a command, but neither what a script in it does nor why the expert says it needs it. It doesn't know the instructions of your experts and projects. **Automatic mode** below a conversation opens what it checked there, with its reasons, and the settings list the latest of all conversations. What was skipped also stands below the reply if the agent found no other way. There you can allow exactly that once, and the work goes on. After three steps in a row that it doesn't let pass, or twenty in all, the app asks you instead. Every decision takes a moment and some tokens, which count for the conversation on the page **Usage**. The model is Claude Haiku if Copilot or your Claude account offers it, because it made no mistake in our trials. Otherwise, as with Azure OpenAI, it is the model of the conversation. `permissions.model` chooses another one.

## Passwords, keys and tokens

The app keeps them back by itself, for every model, and nothing turns that off.

- **Not opened**: `.env`, private keys and other files that are there for secrets, also in the folders of experts
- **Hidden**: in your messages and files and in the results of tools and commands, the model gets `[hidden secret]` in their place. The app knows the usual forms of keys and tokens, words such as `password` with a value behind them, and the values of environment variables with such names
- **Not sent**: addresses of pages, the input of tools, pull requests, shared experts, knowledge and automatic work can't contain them

**Settings > Secrets** lists what was kept back, without the secret itself. If something is none, say so there. The experts can't.

It has limits. A password that looks like any other word gets through where nothing around it calls it one. Pictures and PDFs are not searched. The conversations that the SDKs keep on this computer have the original. Your own files in `~/.tsukibito/experts` go to your own repository as they are.

## Settings

The page **Settings** explains every setting. The tab **JSON** next to it shows the same settings as a file, `~/.tsukibito/config.json`, which you can also open in VS Code or any other editor:

```jsonc
{
  "$schema": "./config.schema.json",
  // Changes on the page keep your comments.
  "defaultEffort": "high",
  "azure": {
    "baseUrl": "https://example.openai.azure.com",
    "models": [{ "id": "gpt-5" }, { "id": "gpt-5-mini", "deployment": "my-deployment" }]
  }
}
```

- `$schema` leads to a file that the app writes. With it, VS Code completes names, explains them and marks mistakes
- Changes apply without a restart, except for `port` and `startAtLogin`. While a reply is in progress, they wait until it is done
- While the file has a mistake, the app keeps the last settings that worked, and the page shows the line
- **Appearance** has the size of the text and the fonts, for example `"appearance": { "fontSize": 13, "fontFamily": "Meiryo", "codeFontFamily": "Cascadia Code" }`. Every font on the computer works. With `"replyUsage": true`, pointing at a reply shows what it has used

### MCP servers

Write them in `mcpServers` in the file, in the same form as `servers` in the `mcp.json` of VS Code.

```json
{
  "mcpServers": {
    "files": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/Users/me/Documents"]
    },
    "example": {
      "type": "http",
      "url": "https://mcp.example.com/mcp",
      "headers": { "Authorization": "Bearer ${env:EXAMPLE_TOKEN}" }
    }
  }
}
```

`${env:NAME}` stands for a variable from the environment or `.env`. Use it for tokens. Servers that need a sign-in in the browser (OAuth) are not supported yet. The app keeps `GH_TOKEN` and `GITHUB_TOKEN` away from Copilot, and so from the servers. A server that needs one gets it through its `env`, such as `"GH_TOKEN": "${env:GH_TOKEN}"`.

### In the network of a company

The app trusts the certificates that are installed on the computer, so charts and pull requests also work with servers that have a certificate of the company.

Behind a proxy, set `HTTPS_PROXY`, and `NO_PROXY` for the servers that are reached without it.

### Where things are kept

Settings, conversations, attached files, requests, projects, results outside of them, tasks, addresses of calendars and part of the sign-in are in `~/.tsukibito`. Set the environment variable `TSUKIBITO_HOME` to another folder to switch all of them at once. An attached file is there once, however many conversations have it, and goes away with the last of them.

What you have typed but not sent or saved stays while you look at another page. What is new, such as a message or a project, also stays over a restart, in the browser and without attached files.

## Development

```sh
npm run dev:server   # The server. Restarts on changes
npm run dev:web      # The UI at http://localhost:5173
npm run typecheck
npm test             # Uses the real SDKs, fake models and Google Chrome. Fetches Electron from GitHub once
npm run test:changed # Repeats the tests that the branch changes, also with a slow app and at other times
npm run eval         # Checks the decisions of a real model. Uses your account and spends tokens
```

[SPEC.md](SPEC.md) lists what the app promises, and every line has a test. [docs/adr/](docs/adr/README.md) explains why it is built this way. The tests that depend on the engine run once with Copilot and once with Claude; `npm test -- --project claude` picks one. If Google Chrome is not installed, set `CHROME_PATH` to another browser based on Chromium. [eval/README.md](eval/README.md) explains when to run `npm run eval`.

- `server/`: runs the conversations and offers an API to the UI
- `server/engine.ts`: the boundary to what talks to the models. Only `server/copilot/` uses the Copilot SDK, and only `server/claude/` the Claude Agent SDK
- `web/`: the UI
- `desktop/`: the window and the icon of the desktop app, and what packs and installs it
- `shared/`: the state of a conversation, and the texts of the UI in `shared/locales/`

To add a language, write a file next to `shared/locales/en.ts` and list it in `index.ts`.

### Handing out the desktop app

`npm run pack` writes the app for the system that it runs on into `out/`, with the scripts that install it. [desktop.yml](.github/workflows/desktop.yml) does this on GitHub for Windows, macOS and Linux, and tries out the result. A tag such as `v0.2.0` publishes it as a release.

To hand out the app from another server, such as Artifactory, add these to the repository on GitHub. Then every change on `main` puts a build there instead, and the apps look there for updates.

| Name | Meaning |
| --- | --- |
| `BUILDS_URL` | Variable with the address of a folder on the server. Files are put there with `PUT` |
| `BUILDS_TOKEN` | Secret that allows this |
| `EXPERTS_URL` | Variable with the address of the repository with the shared experts. Users of these builds then have them without any setting. This one also works for releases |
| `MODELS_URL` | Variable with the address of a mirror of Hugging Face that has the model for voice input. It also works for releases |
| `ELECTRON_MIRROR` | Variable with an address that offers the [releases of Electron](https://github.com/electron/electron/releases/), if GitHub can't be reached. It ends with `/` |
