# Specification

What tsukibito promises to do. Each line is one behavior that a person can notice, with an id that
the tests refer to.

- `npm test` checks every section except *Judgment* against the real SDKs of Copilot and Claude and
  fake models. It needs no account and spends no tokens. It fails when a line has no passing test,
  or a test belongs to no line.
- `npm run eval` checks *Judgment* with a real model, because a fake one cannot tell whether the
  instructions lead to the right decision. See [eval/README.md](eval/README.md).

To change what the app does, change the line here first, then the test tagged with its id, then the
code. Give new lines new ids, and never reuse the id of a deleted line.

## Conversation

- **CHAT-1** A reply appears as it is being written.
- **CHAT-2** A reply can be stopped midway, even while the app is waiting for an answer from the user. From then on, it opens no more files or pages and runs no more commands.
- **CHAT-3** The model can be changed in the middle of a conversation.
- **CHAT-4** A conversation continues where it left off after a restart, or after being closed for lack of use.
- **CHAT-5** When the model fails, the reason is shown and the conversation can go on.
- **CHAT-6** The user's own instructions reach tsukibito and every expert.
- **CHAT-7** The list shows what needs the user first, then what is in progress, then the rest, each from newest to oldest by the time of the last message. It leaves out empty conversations.
- **CHAT-8** Search finds conversations that contain all the words, ignoring case and character width.
- **CHAT-9** A deleted conversation is gone from the list, the search, and the disk.
- **CHAT-10** While tsukibito or an expert uses a tool, the conversation says which one.
- **CHAT-11** A message can be sent while a reply is in progress. It goes out after the reply, and can be taken back until then. What the user types while a message is being sent stays.
- **CHAT-12** When a usage limit of the provider breaks off a reply, it goes on by itself once the limit is over, also after a restart: at the time that a Claude plan names, and otherwise after a minute and then at growing intervals. The conversation shows the time. The user can try at once or give up, and a new message also tries at once, with the model that is chosen for it. The settings of a project can turn this off. Then the reply ends with the reason.
- **CHAT-13** A question leaves the screen when the agent waits for its answer no longer.
- **CHAT-14** In the message field, the key up brings back what the user has written before, and the key down goes the other way until what they were writing is there again. First comes this conversation, then the earlier ones that they have begun in the same project, or without a project with the same expert. The keys do so only in the first and the last row of the text. Elsewhere, and while an input method is composing, they move the cursor. The same text several times in a row counts once.
- **CHAT-15** Outside of projects, the conversation with tsukibito goes on from day to day. The app opens it, with a line where a day begins, and sends nothing before it knows where the conversation is. What was said before the last day comes on request, one part at a time. A search result leads to its part, and from there back to where the conversation is now.
- **CHAT-16** The model gets only what was said on the day of the message. With the first message of a day, it gets an extract of the last one, and it can look up the rest. It can open the files that were attached to what it gets or looks up, and pass them on.
- **CHAT-17** The user can begin another topic within a day. The model then gets nothing of what was said before, but can look it up.
- **CHAT-18** What experts answer and ask is told where the conversation with tsukibito is now, on whatever day it was asked for.
- **CHAT-19** The user can delete a day or a topic of the conversation, or move it to a project. What was asked for there goes along to the project. The rest of the conversation stays.
- **CHAT-20** When the user writes after a pause of 30 minutes or more, and the last reply took more than 20,000 tokens, the model gets an extract of the day or the topic instead of all of it, as on the next day. For the user it stays one conversation. No line shows it, and what they allow, delete or move counts for all of it. It gets everything while a page is open in the browser beside it, or while it waits for the answer of an expert to go on.

## The morning brief

- **BRIEF-1** Each day of the conversation with tsukibito begins with a message from it, the brief: what needs a decision, the tasks that are overdue and the time that is missing, what has ended unseen, and the meetings, the tasks and the work in progress of today. The app puts it together from what it knows, and asks no model.
- **BRIEF-2** Until the user says something on that day, the brief shows how things stand now. Then it stays in the conversation as it was, only what it names goes on to show its state, and without the proposals of **DEV-33** and **DEV-35**. With the first message, the model hears in short what the brief has said.
- **BRIEF-3** On its day, the user can answer the questions with choices in the brief itself, and gets from there to the messages that experts have written for whoever asked for a task.
- **BRIEF-4** If time is missing and it is enough to put off one task without a time of day, the brief names the shortest such task and the next working day for it. One press puts it off, and another one takes that back.
- **BRIEF-5** Beside the conversation stands the plan of today and of the next working day, with the meetings. It makes room for whatever else the user opens there, such as the browser.
- **BRIEF-6** On working days, a notification says once that the brief is there, at the time that the user has set. It doesn't come if the user is looking at the brief or has said something on that day already.
- **BRIEF-7** The user chooses in the settings which of its parts the brief has, and whether the notification comes.
- **BRIEF-8** On the first working day of a week, the brief says in numbers what has come of the week before (**WEEK-1**), and leads to it.

## Attachments

- **FILE-1** Images, PDFs, and text files reach the model in a form it can read, including Shift_JIS text.
- **FILE-2** A file that cannot be read or is too large is refused with the reason.
- **FILE-3** An image or a short text goes to the model with the message. It opens a PDF or a longer text when it needs it: from a page on, only the pages with some words, or a page of a PDF as a picture. So the file isn't sent again with every message.
- **FILE-4** What is attached to a message goes along with the requests that the agent makes because of it, whose first message shows it. For a file from before, the agent names it. That holds for tsukibito, for an expert who asks another one, and for whoever takes over a thread.
- **FILE-5** The app keeps a file once, however many messages and conversations it belongs to, and deletes it with the last of these conversations.
- **FILE-6** An expert can work with an attached file in place, such as with a command or to copy it into the project. Outside of a project (**PROJ-54**), a file is open only to the conversations that it belongs to.

## Voice input

- **VOICE-1** The microphone in the message field records what the user says. The screen shows that it does once there is sound, and no word gets lost from then on, even if the page is busy. This also works in browsers that only write the sound into files, Safari and Firefox. The text appears where the cursor is, with a space if it needs one. It is never sent by itself. Esc throws the recording away, with the text that came from it.
- **VOICE-2** Until the user has decided about voice input, the microphone asks: switch it on, decide later, or have no microphone. The settings and the settings file offer the same choices.
- **VOICE-3** Speech becomes text on this computer. The app fetches the model for that when the user agrees at the microphone or presses the button in the settings, never by itself. It shows how far it is, and says how it ended, even if the user has looked at something else meanwhile. That can be stopped, goes on where a broken connection ended it, and keeps nobody from typing and sending. The model is loaded as soon as it is there, because the first time takes longest.
- **VOICE-4** The model comes from Hugging Face, or from the mirror or the folder that the settings or the build name. A file with other content is refused. A new version of the app with another model deletes the old one once the new one is there. The settings show whether the model is there, and can delete it.
- **VOICE-5** The settings can have Azure OpenAI turn speech into text instead.
- **VOICE-6** A recording without a voice doesn't become text, because a model may make some up. The user hears why nothing came.
- **VOICE-7** A recording is never saved. It ends by itself after 5 minutes and becomes text.
- **VOICE-8** Technical terms come out as the glossary writes them. It has the terms from the knowledge of the experts and the memory of the projects, which the app finds without a model, and those that the user has added. Azure OpenAI also gets at most 100 of them with a recording: first the user's own, then those of the expert or the project of the conversation, then the most frequent ones. Nothing that looks like a secret is among them.
- **VOICE-9** The screen names the words that were put right and those that are written as in the glossary. What was put right can be taken back.
- **VOICE-10** When the user replaces a word of the text by another one, the app offers to remember that. The same goes for up to three words that look like the new one, such as "swap shun" for "swaption". From then on it puts them right, also with a capital letter.
- **VOICE-11** The settings list the glossary with the origin of each term. The user can add terms and remove all of them, also those from the knowledge, and can undo that.
- **VOICE-12** When the microphone can't be used or a recording can't become text, the screen shows the reason. What the user typed stays, and so does what has become text.
- **VOICE-13** While recording, the screen names the microphone, and the user can choose another one, which then stays. An iPhone or iPad nearby is used only if the user has chosen it or there is no other microphone. The sound isn't filtered as it is for calls, because that takes away parts of words.
- **VOICE-14** The user speaks the language that the app is shown in, or the one in the settings, and may mix in English words. The model is told which one it is, because it might translate such a sentence otherwise. It is also asked to leave out what people say while they think.
- **VOICE-15** When a term of the glossary comes out in katakana, the app writes it as in the glossary. It compares the sounds, without a model, also with those of the mistakes in katakana that it has learned. It leaves doubtful words as they are, and abbreviations until a mistake was learned.
- **VOICE-16** What the user has said becomes text at their next pause, while they go on speaking. That needs at least 8 seconds of speech, because a model understands words by the others around them. The texts appear in the order in which they were said, and the user can already correct them.

## Models and settings

- **CONF-1** The models of Azure OpenAI, GitHub Copilot and Claude are listed together. The default model comes first, then the others in this order.
- **CONF-2** A mistake in the settings is refused with the name of the wrong item.
- **CONF-3** API keys are read only from environment variables, and are refused in the settings file.
- **CONF-4** GitHub tokens and sign-ins meant for other tools, such as the GitHub CLI, are never used for Copilot.
- **CONF-5** Settings, history, and login all move together with `TSUKIBITO_HOME`.
- **CONF-6** An MCP server that cannot be reached is shown with the reason, and the others keep working.
- **CONF-7** A change on the settings page applies at once and keeps the rest of the file, with its comments. A mistake changes nothing, and what a page is loading at that moment still arrives.
- **CONF-8** Settings that are changed while a reply is in progress are saved, and used as soon as no reply is in progress. The settings say so until then. The language and the look change at once.
- **CONF-9** Without the API key, the app still starts and names the variable to set.
- **CONF-10** The user can sign in to GitHub from the settings page, and sees why it failed.
- **CONF-11** How much a model thinks can be set for everything, for an expert, for automatic work, and for a message. The most exact one counts, and tsukibito can choose another for one request to an expert.
- **CONF-12** A model that does not offer the chosen level gets the closest one, and a model without levels gets none.
- **CONF-13** The page of an expert changes its model and how much it thinks for this user only. The user's choice counts more than the one in `EXPERT.md`, which stays as it is.
- **CONF-14** The user can sign in to GitHub with several accounts, choose which one to use, and sign out.
- **CONF-15** An MCP server is started with a command or reached at an address. Its settings can take tokens from environment variables.
- **CONF-16** Signing in to GitHub or to Claude gives the model no other tools than before. The app doesn't start MCP servers that are not in the settings.
- **CONF-17** The settings choose the interface and the version of Azure OpenAI.
- **CONF-18** The app works without a settings file.
- **CONF-19** The settings page explains every setting, finds settings by words, marks those that aren't the default, and can reset each of them.
- **CONF-20** The settings file can be edited in the app and in any editor, and applies without a restart. While it has a mistake, the last settings stay in use, and the settings show the line.
- **CONF-21** Whoever edits the settings file gets names completed, mistakes marked and explanations in their language, in the app and in VS Code. The app can open the file there.
- **CONF-22** The app never overwrites what another program has changed in the settings file.
- **CONF-23** The app trusts the certificates that are installed on the computer, such as the one of a company.
- **CONF-24** Requests to models and everything else that the app loads go through the proxy that `HTTPS_PROXY` names, except to this computer and to what `NO_PROXY` names.
- **CONF-25** The sign-in to GitHub is kept in the keychain of the computer, whether it was made on the settings page or with `npm run login`.

## Claude

Every other section holds for Claude as well, unless a line names another supplier.

- **CLAUDE-1** The models of Claude can be chosen like the others once Claude is switched on in the settings.
- **CLAUDE-2** Without a sign-in or an API key, or in a build of the desktop app without Claude, the app says what to do.
- **CLAUDE-3** Keys, sign-ins and settings for other uses of Claude on the same computer are never used.
- **CLAUDE-4** A conversation stays with Claude or with the other models. A change between them is refused, and changes nothing.
- **CLAUDE-5** The usage of Claude counts as much as it costs at the prices of the API, but as nothing if a Claude plan covers it. The page then says what it would have cost.

## Safety

- **SAFE-1** A web page is opened only after the user allows it, or has allowed its site for good, or the judge lets it pass (SAFE-19).
- **SAFE-2** An MCP tool runs only after the user allows it, or has allowed those tools of its server for good that say they only read, or the judge lets it pass (SAFE-19). Until then it asks about those that only read, too. SAFE-26 has the exception.
- **SAFE-3** Permission for a whole conversation covers only the same site, tool, or kind of writing, and only that conversation. It lasts as long as the conversation, also when the app is closed or updated in between. It answers questions that wait already, too.
- **SAFE-4** What the user refuses does not happen, and the model is told that it was refused.
- **SAFE-5** Only an expert with repositories, its own or those of its project, can run commands. tsukibito reads no files other than long results of its tools, the knowledge of its experts, and what its project keeps, and writes only the latter.
- **SAFE-6** An expert reads only its own folder, the folders that its `EXPERT.md` names and the user has allowed, those of its project, and its copies of repositories, whichever tool it uses and even through links. *Development* says what its commands can read.
- **SAFE-7** An expert writes only to its own `knowledge/` and `skills/`, after the user has seen which file of the expert it is, and the content, and allowed it. This includes moving and deleting a file, which only some models can. Copies of repositories and what its project keeps are the exceptions.
- **SAFE-8** The app answers only to this computer, and refuses requests from other web sites.
- **SAFE-9** Images from the internet in a reply are not loaded on their own.
- **SAFE-10** The data of a chart is read only after its address is allowed like that of a page, and again when that leads to another site.
- **SAFE-11** An address that names nothing the app knows is refused, and never leads to another file.
- **SAFE-12** Files that usually hold nothing but secrets, such as `.env` and private keys, are not opened for a model, in no folder and not through links.
- **SAFE-13** Before anything goes to a model, the app hides what looks like a password, key or token in it, and the values of environment variables that hold secrets. That covers the messages and files of the user, and results and mistakes of tools and commands. A file is not saved with the mark in place of the secret.
- **SAFE-14** What looks like a secret doesn't leave in the address of a page, in the input of an MCP tool, in a pull request or with a shared expert, and isn't written into knowledge or automatic work. The model is told why, and the user isn't asked.
- **SAFE-15** The settings list what was kept back and where, without the secret itself, and a conversation says how many there are. Only there can the user say that something is no secret, and take that back.
- **SAFE-16** The user can allow a site for good, reading a site in the browser beside the conversation (**WEB-10**), all tools of an MCP server that say they only read, or changes to a repository (**DEV-17**). That holds for tsukibito, every expert, project and automatic work, and stays when the app is closed or updated, until nobody has used it for 3 months. What commands need outside of their sandbox can be allowed for good for one repository (**DEV-24**). Nothing else can be allowed for good, and the question says so for a tool that may change something.
- **SAFE-17** One list in the settings has all that is allowed for good: first what holds everywhere, then a line that opens for each repository. It says since when, and how often and when it was last used. There the user takes it back, which holds from the next question on, and allows a site ahead, or all sites below one, such as `*.example.com`. What has ended by itself, because it wasn't used for 3 months, stands closed at the end, where the user can allow it again.
- **SAFE-18** `EXPERT.md` can name the sites and MCP servers that an expert uses. That alone allows nothing. The page of the expert shows which of them the user hasn't allowed yet, and allows those that they choose at once.
- **SAFE-19** In the automatic mode, which is the usual one, a judge decides about pages and MCP tools that the user hasn't allowed: a model that is asked apart from the conversation, without tools, and gets only what the user has written, what others passed on, and the step, with secrets hidden. If it gives no clear answer, the user is asked.
- **SAFE-20** The judge is told to let a tool that may change something pass only if the words of the user ask for that. What they choose or write on a card counts as theirs, but not its questions, and no quote or part of a file. What tsukibito, a task or a pull request has passed on to an expert doesn't count as theirs. If there are no such words, or they or the step are too long for the judge, the user is asked without it. It never decides about anything but pages, steps in the browser (**WEB-10**), tools and commands (SAFE-27), nor about a site or a tool that the user has refused in the same conversation.
- **SAFE-21** A conversation says how many steps the judge has stopped there. A click opens beside it what the judge stopped and let pass, with the reasons, and Escape closes that again. At the end of the permissions, the settings have the latest of all conversations, closed until the user opens them. What the judge uses counts for the conversation on the usage page.
- **SAFE-22** In the other mode, only what the user has allowed goes ahead, and no model is asked. A change of the mode counts from the next question on.
- **SAFE-23** The settings choose the model of the judge. Without a choice, it is Claude Haiku, which judged the steps of the evals rightly, from the supplier of the conversation. Where that isn't offered, it is the model of the conversation.
- **SAFE-24** What the judge says no to doesn't happen, and the user isn't asked. The model is told why, and to find another way or to try the same again at the end if it can't do without it. The judge isn't asked about the same step again until the user writes. When the judge says no for the third time in a row or the twentieth time in all, the user is asked instead and sees the reason, until they allow something that it said no to.
- **SAFE-25** What the judge has stopped stands below the reply if the work still needs it, also where tsukibito has asked the expert: the agent has opened no page, used no tool and run no command since it last tried it. The user can allow it there, and the rest beside the conversation (**SAFE-21**), until their next message goes out. Exactly that step then goes ahead once, and the work goes on. This counts as the words of the user for nothing else. If the model comes with another step for the same site or tool instead, and the judge says no, the user is asked.
- **SAFE-26** The user can have the app always ask about a tool, or about all tools of an MCP server that don't say they only read. It then asks each time in both modes, whatever else is allowed, and offers only to allow it once. The settings list this and take it back.
- **SAFE-27** The judge also decides about a command that leaves the sandbox, and about a site that a command in it wants to reach. For a site it gets the latest commands, too. What can't be undone, such as deleting, sending or publishing, never happens without the user, even if they have asked for it: the app knows the usual programs for that and asks each time, and the judge leaves the rest of it to the user, as well as what it can't see through, or stops it if the work doesn't need it. The judge decides about a folder that an expert asks for (**DEV-22**) as well, and never hears the reason that the expert gives. The user is also asked about every command while the review agent looks at code of others, and about every further one once they have refused one in the conversation, except for one that they have allowed for good (**DEV-24**).
- **SAFE-28** A web page that a model has written runs apart from the app. It reads and changes nothing of the app, and reaches no other address: it loads nothing, sends nothing, and opens no other page.
- **SAFE-29** The user can allow several sites together if they belong to one owner, such as `*.example.com`, but not `*.co.jp` or all customers of a service. The question about a page offers that unless the judge has doubts about the page. In the automatic mode, a conversation suggests it once below the reply when that saves enough: at least 3 sites and 20 pages lately, and nothing there was stopped or refused. It goes with the next message, and a place that the user has declined doesn't come again. The settings offer it, too, also for sites that were allowed one by one, and one entry then takes the place of theirs.
- **SAFE-30** While one question for permission is open in a conversation, the user can also answer it in words. A short yes or no, such as "go ahead" or "don't", in any language of the app, does the same as its first button and its last, without a model. A small model reads other answers of up to 200 characters that aren't a question. It takes them for a yes, for a yes to everything like it in the conversation, for a no, or for none of these, and the screen says what it took them for. It never gets the question itself, only of which kind it is. What the user also says goes on as a message, and so does everything that isn't an answer, or that the model hasn't read. What holds for good is allowed only with the buttons. All of this counts only if nothing else is asked there, and if the question was there before the user began to write.

## Experts

- **EXPERT-1** An expert is a folder. A new or edited folder is used without a restart.
- **EXPERT-2** A folder with a mistake is listed with the reason, and tsukibito is not told about it.
- **EXPERT-3** tsukibito can hand work to an expert, who works in the background while the conversation goes on. The answer appears in the conversation with whether the work is done, and tsukibito gets it with the next message.
- **EXPERT-4** tsukibito can hand work to several experts at the same time.
- **EXPERT-5** tsukibito can continue an earlier request in the same conversation.
- **EXPERT-6** When an expert fails, the user and tsukibito are told the reason.
- **EXPERT-8** The user can talk to an expert directly.
- **EXPERT-9** An expert uses the model and only the MCP servers named in its `EXPERT.md`.
- **EXPERT-10** A new expert drafted by tsukibito is saved only after the user allows it, and never replaces an existing one.
- **EXPERT-11** Every expert keeps its face, whichever experts are added or removed. The first eight look different.
- **EXPERT-12** The list of experts leads to a conversation with tsukibito about a new one.
- **EXPERT-13** `EXPERT.md` names the folders that an expert needs. Where they are is a setting of each user, and never gets into a file of the expert by itself.
- **EXPERT-14** The user sees which folders an expert can't read yet, and says where they are on its page. If the place is known from `EXPERT.md` or another expert, one click allows it. Open conversations can then read them, too.
- **EXPERT-15** Stopping tsukibito leaves the experts at work. The user can stop an expert in its conversation, or have tsukibito do it. The request stays, with what was asked, and can go on later.
- **EXPERT-16** tsukibito goes on by itself after the answers of experts only if it has said so when it asked them, and then once for all that it asked in one reply. If the user stops that reply, tsukibito doesn't go on.
- **EXPERT-17** When the user goes on with an expert directly, the conversation that asked shows the final answer.
- **EXPERT-18** `EXPERT.md` can have the name and the description in other languages, too. The screens show those of their language, and the first ones where there are none. The user can call the expert by any of its names.

## Personal repository

- **OWN-1** Naming a Git repository of their own in the settings is all it takes for a user to have the same settings, own experts, standards and glossary on each of their computers. The repository can be empty at first.
- **OWN-2** On a computer that is new to the repository, what the repository has counts. What the computer had instead is put aside, and the settings say where. Experts that only the computer has are added.
- **OWN-3** Changes are saved by themselves within a few minutes, with their history, and get to the other computers. That also goes on while experts work, but what other computers saved never comes in while a reply is in progress. Nothing but the settings, the own experts, the standards and the glossary is saved: projects and conversations stay on the computer.
- **OWN-4** The app saves to the branch `tsukibito` and never changes the main branch, except for an empty repository. It opens a pull request with what the main branch doesn't have, so that the user only has to merge it. What is saved until then goes into the same one. The settings lead to it, or to the page that shows the difference if the app can't open one. What is changed on the main branch comes in, too.
- **OWN-5** If two computers have changed the same lines, the one that updates last counts. The other version stays in the history. The glossary keeps what both have added.
- **OWN-6** The user can keep an expert on this computer only. An expert that is a Git repository itself isn't saved either.
- **OWN-7** Nothing is saved to a repository that everybody can read. Settings with a password or a key in them are not saved until it is moved into an environment variable. The settings page says so.
- **OWN-8** When the repository can't be reached or takes no changes, everything stays on this computer, the settings say why, and the app tries again. It never waits for the server when it ends.

## Shared experts

- **SHARE-1** Naming a Git repository in the settings is all it takes to use the experts in it. They are listed apart from the user's own. `owner/name` means a repository on GitHub.
- **SHARE-2** What others have changed comes in by itself, at the start and every few minutes, or only on request if the user prefers that. It never comes in while a reply is in progress.
- **SHARE-3** What experts have noted on this computer stays when changes come in, also if both sides added to an index. If others have changed the same lines of another file, nothing comes in, and the user sees which file it is.
- **SHARE-4** When the repository can't be read, the experts stay as they were, and the settings say why. The app never waits for the server when it ends.
- **SHARE-5** A new expert belongs to the user alone. An own expert counts more than a shared one with the same folder name.
- **SHARE-6** The app finds Git by itself, or uses the one that the settings name.
- **SHARE-7** The page of an expert shows what the others don't have yet: a whole expert of the user's own, or what a shared one has noted on this computer. The user looks at the files and chooses some of them. The app then opens a pull request to the shared repository, or pushes a branch if the server takes no pull requests from the app. Nothing gets into that repository in another way, and the app never merges.
- **SHARE-8** While a pull request is open, further files of the same expert go into it.
- **SHARE-9** Before the user shares a file, the app points out what looks personal in it, such as a home folder or a mail address.
- **SHARE-10** Once a pull request is merged, what the others have made of its files comes in, and what was noted here since then stays. An own expert becomes the shared one. What the others didn't get of it stays on this computer, and its old folder is put aside.
- **SHARE-11** A build of the app can name the repository with the shared experts, so that its users have them without any setting. They can name another one, or none.

## Development

- **DEV-1** An expert can change the code of the Git repositories that its `EXPERT.md` or its project names. It gets a copy of the latest commit for each request, so the user's own files and other requests stay as they are.
- **DEV-2** A repository is downloaded only after the user has allowed its address, once on each computer. An address with a password is refused.
- **DEV-3** Inside its copies, an expert changes files without asking. Commands run without asking in a sandbox, where they can write only to these copies and to temporary files.
- **DEV-4** Commands in the sandbox see neither the conversations, settings and sign-ins of the app nor keys in environment variables. In the home folder of the user, they see only programs and the packages that these have downloaded, but not their settings, and change nothing there, unless the settings open more (**DEV-21**).
- **DEV-5** A command runs outside of the sandbox only after the user allows it, or has allowed it for good (**DEV-24**), or the judge lets it pass (**SAFE-27**). On a computer without a sandbox, that is every command, also one that only reads.
- **DEV-6** Commands in the sandbox reach a web site only after the user allows it, or has allowed it for good (**DEV-24**), or the judge lets it pass, and no server on this computer. npm doesn't look there for a newer version of itself, so nobody is asked about that. With GitHub Copilot, this works only where its sandbox can open single sites. Elsewhere, commands have to leave the sandbox to reach one.
- **DEV-7** A change leaves the computer only after the user has seen it file by file and allowed it, or has allowed changes to its repository for good (**DEV-17**). It becomes a pull request that the conversation leads to, or a branch if the server takes no pull requests from the app.
- **DEV-8** Further changes in the same request go into the same pull request. No other request can change it, and tsukibito knows that, so that it goes on with the same request.
- **DEV-9** The copies are deleted with the conversation.
- **DEV-10** Whatever a command leaves in a copy, the app never starts it, except for the server of a web app (**WEB-2**).
- **DEV-11** Until a pull request is merged or closed, the app looks at it regularly, without a model: every minute while checks run, otherwise every five minutes. The conversation and the lists say how it stands, also whether it conflicts with what others have merged, and its icon is purple once it is merged. A link to it in what agents write has the same icon. tsukibito and the expert know how it stands as well.
- **DEV-12** When checks fail, someone comments or a conflict arises, the request needs the user. A card in its conversation, and in the one that it was made in, says what is wrong. One press has the expert go on, who then gets the logs of the failed checks and the comments. The card also leads to the pull request, takes another answer to the expert, and closes for those who take care of it themselves. When the user or tsukibito writes to the expert instead, it learns that there is something new, and can read all of it as it is at that moment. The request needs the user until the expert has it, or until they put the request away or end it.
- **DEV-13** With the copy, an expert gets the standards for this repository (**REVIEW-11**) and learns which rules, design documents and linters it has. The user is shown a change only once the expert has said what it does to the architecture, and has answered every line of the standards with a reason. The answers stand above the files, what is broken first. They don't go into the pull request.
- **DEV-14** Only the user has a pull request merged, on a card in the conversation of the request and in the one that it was made in. The card belongs to the commit that the user sees. The app merges it into one commit as soon as the checks have passed and the server allows it. It doesn't merge if new commits, failed checks or comments arrive, or if the expert goes on, and asks again. If the server refuses, the request needs the user and says why. As long as it needs something else first (**DEV-12**), nothing offers to merge it. The card also leads to the pull request, takes an answer to the expert, and closes for those who merge without the app.
- **DEV-15** If the user wants that for a request, its expert begins by itself when checks of its pull requests fail, when they conflict with what others have merged, and when people who work on the repository write something there, the user included. What others and programs write and what comes with an approval still waits for the user. So do checks that have failed again after three attempts without the user, and the request says so, and conflicts that are still there after the expert has published something. The user switches it on and off above the input of the request, or asks tsukibito or the expert for it, and allows it. The expert then begins with what waits already, too. What it changes leaves the computer only as in **DEV-7**.
- **DEV-16** What experts begin by themselves on pull requests stops at a number of tokens per day, which the user can change, and while all automatic work is stopped. The request says so, and the expert begins once that is over. If it can't begin, what is new waits for the user. The answer also goes to the conversation that asked for the request.
- **DEV-17** When the user is asked about a change, they can allow for good that changes to this repository leave the computer without a question, whichever of its addresses an expert has. What **SAFE-14** and **DEV-13** ask for stays, and they are asked about a change that isn't tested (**DEV-26**) all the same. The conversation then says that they weren't asked, how many standards are broken and which files had conflicts, and shows which commands have tested the change, what it does to the architecture and the answers to the standards. The question and the switch of **DEV-15** say whether the user is still asked.
- **DEV-18** An expert can take into its copy what others have pushed since it was made, to the branch of its pull request and to the one that this is for. The app downloads it and writes nothing outside of the copy. Where both sides have changed the same place, the expert resolves that, and nothing is published before it has. The result goes into the same pull request, which then has no conflicts and still shows only its own changes. The user is shown all of these beforehand, and which files had conflicts, unless **DEV-17** spares them the question.
- **DEV-19** Before an expert works in a copy, or goes on there after the app was closed, the app starts the programs that are usual for its files, such as npm for a `package.json`, in a sandbox like that of the commands, without a model. What such a program needs of the home folder, commands can then read: only the folder that the program was installed in, and neither settings nor other repositories. The expert learns which of them still don't start.
- **DEV-20** When a command fails because the sandbox hides a part of a program, the app opens it in the same way and has the expert run the command again, before anybody is asked to run it outside. Only programs that the user could start by their name lead there, never what a command says. When the sandbox stops something else, the expert is told to look for another way inside it rather than to give up.
- **DEV-21** The settings choose what commands can read in the home folder of the user: only programs, which is the usual, or everything but the places of keys and sign-ins. The user can also name folders and files that are always open, even such a place, and others that stay closed to commands and experts, whatever else opens them. What its commands can read, an expert can read with its other tools, too. The data of the app stays hidden, and the review agent sees only programs.
- **DEV-22** When the sandbox keeps something from its commands, an expert can ask for a folder or file to read, for a site, or to run a command outside, for one of its copies. The question shows the reason as the words of the expert. The user allows it for the request, a command for once, or for good (**DEV-24**), or declines, and the expert goes on with the answer. If they decline that a command runs outside which the sandbox has stopped, the expert hears that it can still ask for the folder or the site alone. Nobody is asked about what stays closed: the whole home folder, the places of keys and sign-ins, the data of the app, what the user has closed (**DEV-21**), and servers on this computer.
- **DEV-23** A command that was allowed beforehand leaves the sandbox once, and only if it is exactly the one that was allowed. All others stay in it.
- **DEV-24** A folder, a site or a command can be allowed for good for one repository, whichever of its addresses an expert has. That holds in every copy of it, for the same command only, and the expert learns with the copy which commands these are. It holds neither for what can't be undone or sends something, nor for the review agent. The settings list it by repository and take it back, which counts from the next message on.
- **DEV-25** When the app opens the folder of a program for commands, or the user allows what an expert has asked for, the conversation says so in one line. What the judge lets pass is only in its record, as every other step.
- **DEV-26** An expert names the commands that have tested its change. The app knows by itself which commands have run and how they ended. If none is named, or one has failed, ran before the files changed for the last time or the copy got what others have pushed, or can hide a failure, such as in a pipe, the change goes back to the expert once, with what exactly is wrong and how to go on. So does one of which the expert says that something isn't tested, with these words. The same holds for a command that looked at nothing: one that ends well whatever the code does, such as `echo`, and a run in which, by its own output, no test has run. Changes to nothing but texts for people and pictures need no tests.
- **DEV-27** With a change, the user sees the commands that have tested it and how they ended. If something is still missing, that comes first, with the reason in the words of the expert.
- **DEV-28** When the sandbox stops a command and the same thing ends well later, or other commands test the change, the app keeps what was different, for the repository and on this computer only: a program whose folder it has opened, another way to write the command, or the folder, the site or the way outside that was allowed. Before an expert begins with another copy, the app opens such programs, and the expert learns the rest. It still has to ask for what needs that. No model decides about it, a command with something secret in it isn't kept, and neither is what hasn't helped for three months. What was learned can be a makeshift, so the expert gets it as a hint, with the model that found it, and is told to check that it does all that the usual command does and to use a better way if there is one. Of several other ways for a command, only the one that has helped last stays. It goes away when the usual command works in the sandbox, when the sandbox stops it, too, and a month after it was found, however often it was used.
- **DEV-29** The settings list by repository what has helped, how often, when last and which model found it. The user can have the app forget it.
- **DEV-30** When an expert is about to end its answer although the sandbox has stopped a command, or tests have failed without a word, and nothing has done that work since, the app has it go on once: it looks for the cause and for another way, or asks for what is missing, and then answers. That doesn't happen after the user has declined what it asked for, or has seen how its change was tested.
- **DEV-31** While a copy has changes that aren't published yet, a line above the input says how many files these are, and how many lines are new and gone. One press shows them beside the conversation, also during the work: every file with its differences, below or beside each other, and the unchanged lines around them on request. A place that still has the marks of a conflict is shown with them. No model is asked for any of this.
- **DEV-32** What **DEV-31** shows is brought up to date after each edit and each command. What was written last comes into view until the user reads something else there, and again once they ask for it. The conversation says which file is being written.
- **DEV-33** If the sandbox has stopped the same thing in three requests within a week, such as starting a server, and an expert works on the repository of tsukibito, tsukibito proposes to have that improved, before the first message of a day or a topic. It says what has failed, what the sandbox is for, and that the app would change, not the user's repositories. The user sees the text that the expert would get, and asks for it, puts it off until it has come back as often once more, or never hears of it again. The text names what was wanted, the error, usual programs, the system and how often, and says that what the sandbox protects has to stay protected, but it names no code, file, repository or command of the user, and no model writes it. What the user decides anyway, which folders and sites are open, isn't proposed.
- **DEV-34** The user points at lines in what **DEV-31** shows to add them to the message (**PROJ-41**): a button stands on the line under the pointer, and pulling it takes several lines. The message then has the file, the numbers of the lines, and how they begin, with a mark for what is new and what is gone.
- **DEV-35** tsukibito proposes to look at the verification of a repository again, at the same places as **DEV-33**, but only for a reason: in two requests within 30 days, checks on GitHub have failed although the tests had passed here, or the same tests have ended in two ways with the same files; the changes of three requests in a row weren't tested; the repository has got a new part, such as a backend beside a frontend; or the tests of a change usually take five minutes or more, or twice as long as before. The app sees all of that without a model. It explains what a verification is, what it has noticed and what that means. The user sees the text and asks whoever has changed the repository last for it, in the same project. Or they put it off until there is a new reason, which for the time is twice what it was, or never hear of this repository again.
- **DEV-36** ⌘D, on Windows and Linux Ctrl+D, or what the user has chosen instead, goes into what **DEV-31** shows, opens it if necessary, and goes back to the message field from there. The line above the input shows that key while ⌘ is held. The user begins at the first change in view, or where they were before if that is in view. If it wasn't open, they begin with the first change, or during the work with what was written last. The arrow keys go from line to line, and take several with Shift. N goes to the next change, and Shift+N to the one before. Enter adds the lines to the message (**DEV-34**), which the user goes on with, and Esc goes back without them. The line stays where it is on the screen while the expert goes on writing.
- **DEV-37** Above the differences stands which change the user is at and how many there are, such as 3 of 12. Lines that follow each other count as one change, also in a file that is closed. The number goes along with the keys and with scrolling. The user puts another number in its place to go there, which opens the file if necessary.
- **DEV-38** The card that asks about a change (**DEV-7**) shows each file like **DEV-31**: whether it is new or gone, its lines with their numbers and the colours of the language, and the unchanged lines around them on request. What Git says besides them, such as that a file can now be run as a program, stands above them. What can't be drawn that way is shown as Git writes it. Files that the user shares (**SHARE-7**) look the same, without the lines around them.
- **DEV-39** Before an expert changes code, it names what has to hold for the work to count as done, and how it will verify each of these conditions. The conversation shows them where the first ones were named, each with who wants it: the user, or the expert whose idea it is. The expert goes on without waiting. They stay for changes to the same pull request, also when someone else takes over (**THREAD-7**). Once the work is done and no pull request of it is open, the next message is about other work, with conditions of its own. A change to texts only needs none.
- **DEV-40** As long as the work isn't done, the user adds, rewrites and drops conditions in the conversation. A press on one shows it beside the conversation. An expert only adds some and says how it verifies them, so what the user has dropped doesn't come back. While the expert works, it hears of what the user has changed before it ends its answer, or else with the next message, which the conversation says.

## Web apps

- **WEB-1** In the desktop app, an expert tries a web app that it changes, in the browser beside the conversation (**WEB-9**). It names the command that starts the server in its copy, and the app opens the page as soon as the server answers. If it doesn't, the expert learns what the server has said.
- **WEB-2** The server runs without a question in a sandbox that shows it what commands see (**DEV-4**). It writes only to the copy and to temporary files, and reaches neither the network nor other servers on this computer, only a second one of its own. On a computer without this sandbox, it is a command outside of it (**DEV-5**).
- **WEB-3** Only this computer reaches the server. The app stops one that also answers others, and tells the expert why. The server ends with the conversation, with the app, when the expert starts another one, when the user stops it or closes its tab, and 15 minutes after its last use, unless the user looks at it then.
- **WEB-4** A page of a web app reaches only the server that it comes from. What it would load or open elsewhere, the browser doesn't, and the expert learns the address. The browser shows the user no questions of a page, and forgets everything when the page is closed.
- **WEB-5** The expert reads a page as text, with its errors and what the server has said since the last time. It presses, types, picks an option, waits for a text, or changes the width of the page, in several steps at once. If one fails, the rest isn't done, and the expert learns why. It gets a picture only if it asks for one.
- **WEB-6** The page stands beside the conversation in the desktop app until the user closes it there, and in the thread of a project once the user opens it. The user goes back and forward, reloads it, opens another address, and has it as wide as a tablet or a phone. Below the page stands what the expert does on it, and what it is about to press is marked. The user can also read what the server says. Nothing of the app is hidden behind the page.
- **WEB-7** Whoever presses or types something on the page while the expert is at work takes it over. The expert waits until the user gives it back or the reply ends, takes no further steps then, and sees the page as the user has left it.
- **WEB-8** The user stops the server and starts it again without a model. The expert learns that it was stopped.
- **WEB-9** The browser beside a conversation has tabs, for a web app and for any page of the web. The user opens and closes them, also without an expert, and can open a page in their usual browser instead. A page that opens another one gets a tab for it, and one that doesn't open says why. The app itself never opens there. What the user has opened stays until they close it, and what only the expert has used closes 15 minutes later unless somebody looks at it.
- **WEB-10** In the desktop app, tsukibito and every expert use sites in this browser. Before the model sees a page, the user has allowed its site there once, for the request or for good, or the judge lets it pass (**SAFE-19**). The same holds after a link to another site. That covers reading and following links. Whatever may change something on a site needs a yes of its own each time, from the user or from the judge, who leaves what can't be undone to the user (**SAFE-27**). The question names the site, what is pressed and what is written, for all steps there at once. When a page asks for a confirmation while the model operates it, the answer is no.
- **WEB-11** Only the user signs in to a site. The model asks for it and waits, sees nothing until the user says that they are done, and can't write into a field for a password. The app notices a sign-in by itself as soon as the user writes a password, also in a frame of the page. The sign-ins hold for all conversations until the app closes. From the first one on, only the user decides whether the model may read a site, because it could show what is meant for them alone.
- **WEB-12** The user points at a part of a page in the browser to add it to the message (**PROJ-41**). What is under the mouse is marked, and pressing it does nothing on the page. The message then has the address, where the part is on the page, and what it says. Without a press, the user leaves it by a button or with Esc. While the model is at work on the page, they can't begin with it.
- **WEB-13** Once an expert has tried a web app, the conversation lists what it has tried, whether that works, and what was wrong before a correction. For each of them, the user opens the page as it was at that moment, beside the conversation and in every browser, also when the server has long stopped. These pictures go with the conversation. The expert is told to keep what it has tried as a test where the repository has tests for a browser.

## Reviews

- **REVIEW-1** The user can have the review agent look at a pull request of someone else on GitHub, by its address. It gets the difference, what the author and others say, and a copy of the code, in which it can run commands as in **DEV-3**. It has no MCP servers.
- **REVIEW-2** The agent drafts a summary, and comments on lines of the difference. The user sees them there and can change and delete them, and write their own. They stay after a restart.
- **REVIEW-3** Nothing goes to GitHub until the user sends it. Then all drafts go as one review in the user's name, with an approval or a request for changes if the user wants that. GitHub takes only comments on the user's own pull requests. If it refuses, the user learns why, and the drafts stay.
- **REVIEW-4** The user can talk with the agent about the pull request, and have it change the drafts. What the user has written stays unless they ask for something else.
- **REVIEW-5** The page with the reviews shows how each one stands.
- **REVIEW-6** The page also lists the pull requests that wait for the user's review on GitHub, on every server that experts, projects or earlier reviews work with. One click has the agent look at one. Finding them uses no model. If a server doesn't answer, the page says why.
- **REVIEW-7** A pull request has one conversation. When its address comes again, for example because the author has answered, the agent looks again there.
- **REVIEW-8** Once the user switches it on, the agent begins by itself with what someone then asks the user personally to review. What a team is asked for, and what waits already, stays for the user to begin. The switch holds on one computer only.
- **REVIEW-9** Reviews that began by themselves stop at a number of tokens per day, which the user can change. The next ones have their turn on the next day. While all automatic work is stopped, nothing begins, and what was asked in that time stays for the user to begin.
- **REVIEW-10** The agent gets what the repository says about reviews and its code: each `REVIEW.md` in or above the folder of a changed file, and the names of other rules for these files, skills, guidelines and design documents. They come from the branch that the pull request is for, so its author can't change them. The page names the rules.
- **REVIEW-11** Standards say what must hold in the code that is reviewed and in what experts change (**DEV-13**), line by line, for every repository or for chosen ones. The app comes with one for the architecture and one for the code itself, which are for every repository, and with one for apps and one for quant libraries, for which the user chooses the repositories. The user can change them and write their own. A team shares theirs in the repository with the shared experts. An own one counts instead of a shared one or one of the app with the same id.
- **REVIEW-12** The app takes drafts from the agent only once it has said what the pull request does to the architecture, and has answered every line of the standards for this repository with a reason. After new commits it has to answer again. The page shows all of it above the summary, what is broken first. It doesn't go to GitHub.
- **REVIEW-13** If a standard can't be read, reviews can't begin and changes can't be published, and the user learns which one and why.
- **REVIEW-14** When the user says in the conversation what reviews should look at, the agent can add it to a standard, or to one for this repository only. The user sees it first and decides. It can't change what the team shares.
- **REVIEW-15** What a linter, a type checker or a formatter can check is left to it. The agent learns which of them the repository has for the changed files, and which checks of the pull request have passed, failed or not ended yet. If there are no linters, it is told so, and suggests one to the user. When the agent wants to add a line to a standard, it has to say whether a linter could check it, and the user sees which rule that is before they decide.

## Requests

- **REQ-1** Each request to an expert is its own conversation, listed with its title, state, date, and conclusion from the moment it is sent.
- **REQ-2** A request is *in line* until the expert can begin, *working* while the expert works, *waiting* while it needs the user, and *done* when the expert or the user finishes it. Sending more reopens it.
- **REQ-3** Questions from an expert can be answered in the conversation that asked for the work.
- **REQ-4** tsukibito can look up its own past conversations and requests to every expert, and an expert only requests to itself. Each names its project, and those of the same project come first.
- **REQ-5** Where the user begins something new with tsukibito, it names what needs the user, tsukibito's own questions included, what is in progress, and which work ended unseen. An expert in the list on the left leads to such a request, or to a new one if there is none.
- **REQ-6** Only as many requests are in progress at once as the settings allow. The others start by themselves as soon as there is room, which a request also makes while it waits for the user. A message from the user doesn't wait in line.
- **REQ-7** What was in progress or in line when the app was closed goes on when it is opened again, automatic work included. After five attempts, the app gives up and says so.
- **REQ-8** Work that takes several steps shows them: all of them in a box in its conversation, where the expert has named them, with those that are done, and the current one wherever the app says that the work is in progress. While the list is out of view and the work isn't done, the current step stands above the input, and a click on it leads to the list. The expert names them and says how far it is beside its other tool calls, so that it costs no further call of the model. They outlast a restart. Once the expert finishes, all are done. New steps after that, or after a message of the user, get a list of their own.
- **REQ-9** When the user names a model for work that they have someone do, or how much it should think, the request is done just so. Some words of the name are enough. If no model fits them, or several do, tsukibito hears which there are. A model that lacks the level gets the closest one (**CONF-12**), and a request that goes on stays with its supplier (**CLAUDE-4**).
- **REQ-10** In a request, too, the user can have another one begun that stands on its own, by tsukibito or by any expert that can be asked there. Nothing but their own words begins one. It has its own place in the lists, and goes on when the one where they asked is stopped or deleted. Its answer is shown there as well.
- **REQ-11** With the first message of a conversation, tsukibito gets the requests that it can go on with in short, at most 12: what is open first, then what has ended last. So it can go on with one about the same topic without looking for it.
- **REQ-12** Outside of projects, too, tsukibito can do a request itself in the background. It can open only the files that are attached to it.

## Decisions of the user

- **ASK-1** When tsukibito or an expert needs a decision, it can ask with choices on a card: up to four questions, each with what follows from a choice, what is recommended, and why. From a table, the user takes any number of rows.
- **ASK-2** The last choice is an answer in the user's own words. What the user writes anywhere else never counts as the answer.
- **ASK-3** Such a question holds nothing up. The conversation goes on below it. It stays in its place, also after a restart, until the user answers or closes it, a new one replaces it, or the request is over. An answer that comes later is refused.
- **ASK-4** The question of an expert also shows in the conversation that asked for the work. The answer goes to the expert without a call of tsukibito's model.
- **ASK-5** The user can reply to what tsukibito or an expert has said, or to marked words in it. The reply carries the quote. It goes straight to who said it, or to tsukibito if the user prefers.
- **ASK-6** What the user says to an expert in a conversation of tsukibito is shown there together with the answer. tsukibito hears of both with the next message.
- **ASK-7** Before deciding, the user can ask back. The question stays open meanwhile.

## Projects

- **PROJ-1** A project brings together experts, repositories, and folders for one goal. The user creates, changes, and deletes it. What is changed counts from the next message on.
- **PROJ-2** A project has its own conversation with tsukibito. What is asked there belongs to the project, is listed beside the conversation as threads, and opens there.
- **PROJ-3** In a project, tsukibito can ask only the experts that are chosen for it, or all of them if none is.
- **PROJ-4** The goal and the rules of a project reach tsukibito and every expert who works on it, and no other conversation.
- **PROJ-5** tsukibito and the experts keep what matters to a project in its memory, and results in its files, without asking the user. Every later conversation of the project knows what there is and can read it. Files never push the memory out of the list, and tsukibito can search for what is too old for it. Nothing is written elsewhere, and no file of another request is replaced by accident.
- **PROJ-6** The user reads the memory and the files beside the conversation, sees who wrote them, saves copies, and deletes them.
- **PROJ-7** An expert who works on a project can read its folders in place and change the code of its repositories.
- **PROJ-8** Deleting a project deletes its conversations, its memory, and its files. The folders and repositories that it names stay.
- **PROJ-9** A project is a folder with a `PROJECT.md`. Edits by hand count without a restart. A mistake in it is shown with the reason, and everything else keeps working.
- **PROJ-10** The list on the left shows how each project stands, and whether something in it needs the user or is new. The start page of tsukibito names the project of each request.
- **PROJ-11** A project shows how many requests are in progress, of those that the settings allow at once.
- **PROJ-12** Automatic work can belong to a project. What it starts is a request of that project, and it is deleted with the project.
- **PROJ-13** A project can be paused. What is in progress breaks off, nothing begins, and messages wait. When the user resumes it, the work goes on from there, and a question that was open is asked again. Automatic work of the meantime is not made up for.
- **PROJ-14** A project can be archived. It is then paused, leaves the list on the left and no longer counts among what needs the user. It keeps everything, and the user can bring it back.
- **PROJ-15** A project can have a model and an effort for its new conversations with tsukibito, and others for its requests and automatic work. An expert that has its own keeps them. A request never gets the model that the project names for tsukibito only.
- **PROJ-16** The page of a project shows what the project has used in this month.
- **PROJ-17** A conversation can be moved into a project, into a new one, or out of its project. The requests that were made in it and what they have used go with it. If the project lacks an expert of one of them, everything stays where it is. From the next message on, it works as one of the project.
- **PROJ-18** A request in a project that fits none of its experts goes to tsukibito itself, in the background and beside the conversation like any other. It can read the folders and change the code of the repositories of the project, so a project needs no experts.
- **PROJ-19** An open conversation of a project hears with its next message what others have changed in the memory and the files.
- **PROJ-20** tsukibito continues an earlier request only in the project that it belongs to. Elsewhere it makes a new one, so that no rules or answers get from one project into another unnoticed.
- **PROJ-21** The settings of a project have parts, each with an address of its own. The user adds and removes repositories and folders one by one in one of them, and what the server refuses stays in its field.
- **PROJ-22** A result that is saved in a project is a card under the reply that saved it, and under the answer of the request in the conversation of the project. A click opens it beside the conversation, where it can take the whole width.
- **PROJ-23** What replaces something in the memory or the files is a new version, whoever wrote it. The user can look at every earlier one, sees who wrote it, when, and what it changed, and can bring one back as the newest. Deleting something deletes all its versions, and the user can delete all earlier ones (**PROJ-53**).
- **PROJ-24** The list of threads begins with those that need the user. Next come results that the user hasn't opened and pull requests that are open, then what is in progress, and what has ended last.
- **PROJ-25** Each thread in the list says in one line how it stands: what it asks, which step (**REQ-8**) it is at or else what was written last, or its conclusion. It also names who is in charge and who helps, and says how long ago the last change was, or since when someone is at work. No model is asked for that line.
- **PROJ-26** The user puts a thread away, which folds it at the end of the list and takes it off what needs the user. It comes back when the user wants it, when it goes on, or when its pull request needs work.
- **PROJ-27** The list can be searched, also for pull requests and files, and shows only the threads that one expert works on if the user wants. The latest results stand above it.
- **PROJ-28** What a thread has made is one click away in the list: its files, and its pull requests with their repository, title and state. A failed check or a conflict is red there, and the line above goes on saying what the thread is about. The pull requests also stand above its input.
- **PROJ-29** A button copies what is open beside the conversation as it is shown, with headings, tables and the marks of a comparison. Pasted into a mail, it looks like that.
- **PROJ-30** For each project the user chooses which notifications (**AUTO-9**) come: those of tsukibito, and those of the requests, of which they can keep only the ones that need them. Without a choice, all come. The settings show what the choice means for the latest conversations.
- **PROJ-31** When a conversation gets no reply, the user can start tsukibito anew in a project. Its conversations stay, and a reply in progress goes on from there, also if the agent doesn't answer any more. The requests aren't touched.
- **PROJ-32** The settings of a project show about how many tokens it adds to each conversation and request, and what they are for.
- **PROJ-33** The settings of a project list its memory. The user corrects a note there by hand, which spends no tokens, or tells tsukibito in words what to correct or delete. A note that someone has changed in the meantime isn't overwritten. A corrected note leads to its earlier versions.
- **PROJ-34** To correct something in the memory or the files, a model sends only the text to replace and the new one, not the whole file. If the old text isn't there exactly once, nothing changes, and the model hears why.
- **PROJ-35** An Excel file of a project opens beside the conversation as a spreadsheet that calculates. The user changes it there as in Excel, also with the same keys, such as ⌘B for bold. That is saved by itself: as one version for as long as the file stays open. The spreadsheet stays in its place then. Nothing overwrites what somebody else has saved meanwhile until the user has chosen between the two. An earlier version is only shown. Above the spreadsheet stands what of the file can't be shown, calculated or kept.
- **PROJ-36** A model writes a spreadsheet as CSV with formulas, which can say how their results are shown, and the app makes the Excel file. If it changes one, only the cells that differ change. The rest keeps its look, and formulas follow the rows and columns that move. A formula that the app can't calculate, such as one that reads another file, keeps its last result, and the model hears of it. The model hears which cells have an error and which formulas begin or end beside a new row, and nothing is saved while a formula can't be read. It reads every spreadsheet with its results or with its formulas.
- **PROJ-37** The comparison of two versions of a spreadsheet lists the cells, rows and columns that somebody has changed, not the formulas that only follow them.
- **PROJ-38** An expert fills a sheet of a spreadsheet from a file with a table, such as a CSV, by naming the file. Its numbers go through no model. The sheet holds what the file holds: nothing in it becomes a formula, and a date with the year at its end, such as 11/12/2026, stays text, because it could be two days. A model sees the beginning of the sheet, can't write anything else under the name of the file, and hears which formulas name single rows, because these can move.
- **PROJ-39** A copy of a file of the user, and a sheet that was filled from one, say where they come from until somebody writes something else there. Beside the conversation, the user sees when that file has changed since or is gone. With a click they read it again without a model. A sheet can also be filled from another one, such as that of the next day. Each time is a version of its own. In a spreadsheet, only that sheet is filled anew: the others keep what the user has changed there, formulas follow the rows that move, and those that begin or end beside a new row are named.
- **PROJ-40** The user rewrites a text in the memory or the files where they read it, without a model: a single paragraph, list or table of a text in Markdown, or the whole of any text. It becomes a version of its own. If someone has changed the file in the meantime, nothing is overwritten, and what the user has written stays in its field. The ends of lines stay as they were, and a CSV in Japanese opens in Excel as before.
- **PROJ-41** The user adds parts of the project's files to a message, so that nobody has to guess what it is about. The message field offers the file that is open beside the conversation, or what the user has selected in it: words, or cells, of which the message then says where they are and what they show. One click adds it, another takes it out again, and what the user hasn't added doesn't go along. A paragraph, list or table has a button of its own for that. A message can have several parts, which stay with it until it is sent. It carries the beginning of each and the name of its file, not the whole file. It goes straight to whoever is in charge of the thread if one has written all of these files last, and to tsukibito otherwise or if the user prefers.
- **PROJ-42** An expert can write a result as a web page with scripts, such as one to try numbers out. It runs beside the conversation. A line below it, where it moves nothing under the pointer, says what is wrong when a script fails, and which addresses it doesn't reach (SAFE-28). The user can mark words in it and add them to a message (PROJ-41). The comparison and the rewriting show its text. A model that saves a page hears what in it can't work. A saved copy can't load anything either.
- **PROJ-43** The user hands a result over to somebody without the app as one file: a text in Markdown as a page for any browser, a CSV as an Excel file with the same values, a diagram as a picture (**PROJ-59**), and anything else as it is. They save it, or put it into a shared folder that the settings name. A file of that name is only replaced after they confirm it. Experts don't write there.
- **PROJ-44** A text in Markdown shows a table or a chart of another file of the project where it names that file: `![Gaps](gaps.csv)`, `![HPL and RTPL](gaps.csv?x=Day&y=HPL,RTPL)`. So nobody writes its numbers again. It is drawn from what the file holds now, a spreadsheet with the results of its formulas and their formats. An earlier version of the text shows what the file held when that was written. Below stand the name of the file and when it was saved. What can't be drawn says why in its place. Copied or handed over, a chart is a picture.
- **PROJ-45** When such a file gets new numbers, a line above the text says that the text is older, and prepares a message that asks for a new one. The file can be read again from there (PROJ-39). A model that saves a text hears what in it can't be drawn, and one that saves such a file hears which texts show it.
- **PROJ-46** The user adds files and folders to a project beside the conversation: they drop them there, choose them, or write a path. A file is copied or used where it is, as the user wants, and a folder is always used where it is. What is dropped is used where it is, unless the user drops it on the place for copies. The desktop app knows where that is. A browser doesn't tell it, so there every file is copied, and for a folder the app asks for its path. A picture from a page has no place of its own, so it is copied, too. A file that usually holds secrets, or one of more than 100 MB, isn't copied.
- **PROJ-47** The project keeps the same content once. Another content under a known name is a new version of that file. What is attached to a message in a project is put into the project's files with one click. A line says what has become of what the user has added or stopped to use, and undoes it with one click, unless somebody has changed the file since.
- **PROJ-48** The list of files can be searched, also by who wrote them, and is in the order of time or name. It has what the project uses where it is, and says when that can't be opened now, or when a file isn't the same as its original any more. That one is read again from there. A folder on a network that doesn't answer holds up nothing else.
- **PROJ-49** A folder or a file that a project uses where it is opens beside the conversation: a folder with its folders and then its newest files, a file as the app shows its kind. Nothing outside of what the user has given to the project opens there.
- **PROJ-50** The model reads a PDF or a picture among the files of a project as it reads an attached one (**FILE-3**).
- **PROJ-51** The user pins files of a project, and unpins them, with a button or by dragging their row. Pinned files stand above the others. Every conversation of the project has their names from the beginning, also of those that are too old for the list, and an open one hears of a new pin with its next message. A file stays pinned when it gets a new version. In the order of time, a line in the list says behind which file nobody is told of the rest.
- **PROJ-52** The rules of a project (**PROJ-4**) stand above its files. The user changes them there, and undoes that with one click. What they have written stays while they look at something else. If the rules have changed in the meantime, nothing is overwritten.
- **PROJ-53** Below its files, a project shows how much room they take: as they are now, their earlier versions, and what is attached to messages, where the same content counts once. What is used in place doesn't count. The files can be listed with the largest first. The user deletes all earlier versions at once, after a warning. The newest ones stay with their numbers.
- **PROJ-54** What the user attaches to a message in a project is open to all of its conversations, without another copy. The model finds it by its name or by the conversation it came with, and uses it like a file of its own conversation (**FILE-3**, **FILE-4**, **FILE-6**). The list of files has it in a group of its own at the end, which stays closed until the user opens it or searches. It names the conversation, and shows the file beside it, also a picture. What is only there goes away with the last conversation that has it. A file that usually holds secrets isn't open to the others.
- **PROJ-55** An expert writes a diagram of a system as a short text: stages, the parts in each of them, what goes from part to part, and the way that matters most. The app draws it, so nobody has to say where anything stands. No text stands on another one, on a line or on a part, however the parts are joined. The diagram goes from left to right if there is room for that, and from top to bottom otherwise. The comparison and the rewriting show its text.
- **PROJ-56** A line of such a text that can't be drawn is left out, and below the diagram stands which one and why. A model that saves a diagram hears the same.
- **PROJ-57** The user chooses on a diagram how it looks, without a model: one look for their own work and one to show it to others, each with or without explanations, technology and small charts, what the colours say, the direction, and the size of the text. What they choose belongs to the file, also when it gets a new version, and changes nothing in it.
- **PROJ-58** A part of a diagram can have a small chart of a CSV or Excel file of the project, drawn from zero and from what the file holds now (**PROJ-44**).
- **PROJ-59** Copied or handed over (**PROJ-43**), a diagram is a picture with its title. It has the look that the user has chosen, on a light ground.

## Threads

- **THREAD-1** A request in a project is a thread: one topic, however many experts it takes. One expert, or tsukibito, is in charge of it until it is done.
- **THREAD-2** Whoever is in charge can ask other experts of the project for a part. They go on by themselves once all the answers are there. The thread shows whom they have asked for what, how that stands, and the answers. No call of tsukibito's model is needed for it.
- **THREAD-3** An expert who helps can't ask others, and whoever is in charge can ask only a limited number of times until the user writes again. What automatic work may use counts for all of them together.
- **THREAD-4** Only whoever is in charge asks the user to decide something. The permissions that a helping expert needs, and the cards for its pull requests, are in the thread and in the conversation of the project. The switch of **DEV-15** counts for the pull requests of everybody who works on the thread.
- **THREAD-5** The list shows the thread and not its parts. It is in progress for as long as someone helps. Stopping, moving or deleting it does the same with the parts.
- **THREAD-6** Above what comes from a thread in the conversation of the project, a link names the thread and opens it beside the conversation. While the mouse is on the link, a window shows the steps of a thread that is at work, or else what it needs and has made. It shows nothing for the thread that is open already.
- **THREAD-7** The user can put another expert of the project, or tsukibito, in charge of a thread while nobody is at work on it. The conversation so far, the steps, an open question and the pull requests stay in the thread, and whoever was in charge helps from then on. The change itself uses no tokens: the new one hears with the next message what the user has said, which steps are done and what was answered last.
- **THREAD-8** The user gives a thread another title with a click on the title of the open thread, or in the list. It stays when the thread goes on or somebody else takes over, and the search finds it. Escape takes back what was typed. A button beside the field suggests a title. Only that asks a model, a small one if there is one, and what it uses counts for the thread.
- **THREAD-9** Each thread in the list has a menu. It gives the thread another title, marks it as done while it waits for the user, puts it away or gets it back, and deletes it after a question. While the menu is open, the keys that stand in it do the same.

## Tasks

What the user has to do. Only where they talk about it with tsukibito is a model involved (**TASK-25**).

- **TASK-1** The user pastes a message anywhere on the page, or writes a line, and gets a task with what to do, who asked, and until when. The screen marks where in the message it has read that. Nothing is added before the user agrees. They can write the next message at once, and one that couldn't be saved comes back.
- **TASK-2** A due date is never guessed. If the message doesn't say it clearly, the screen says so and offers the days that the message names. "Tomorrow" is the day after the one on which the user pasted the message, even if they add the task later.
- **TASK-3** If the message names a meeting that is in the calendar, the task is due when that meeting starts.
- **TASK-4** A message from somebody with open tasks can move the due date of one of them instead of adding another.
- **TASK-5** The plan puts the open tasks into the time between the meetings, those that are due first at first. What was not done moves on by itself.
- **TASK-6** The settings say when the user works, and how much time of every day stays free for sudden requests. The user can take single days off.
- **TASK-7** The user can choose the day for a task, by dragging it or in its fields, and the first day on which it can be done. The plan keeps to both.
- **TASK-8** If a deadline can't be met in any order, the screen says how much time is missing and until when, already before a new task is added. It offers a message that asks for more time. If only the days that the user has chosen are the reason, it offers to choose them again.
- **TASK-9** The list shows the open tasks by the day on which the plan begins them, and how full each day is.
- **TASK-10** The calendar shows a week with the meetings, the tasks between them, and what is due on each day.
- **TASK-11** Every field of a task can be changed. Adding, finishing, moving, and deleting can be undone. For a finished task there is a message to whoever asked for it.
- **TASK-12** Finished tasks stay in a table that can be sorted, filtered, and copied to Excel.
- **TASK-13** Meetings come from any number of calendars in the iCal format, such as the secret address of a Google calendar. This includes repeated, moved, and cancelled meetings, other time zones, and whole days. What the calendar shows as free, or the user has declined, takes no time.
- **TASK-14** If a calendar can't be read, the screen says why, and the plan goes on with the meetings of the last time.
- **TASK-15** The address of a calendar stays on this computer, outside the settings. Neither the screen nor an error shows it again.
- **TASK-16** Where the user begins something new with tsukibito, it says how many tasks are planned for today, and whether time is missing.
- **TASK-17** A task can belong to a project, which lists its tasks beside the conversation.
- **TASK-18** If a task fits the field of an expert, the screen offers that this expert does it, both before the task is added and later. The user can also give it to another expert. No model is used to find the expert. If several fit equally well, none is offered.
- **TASK-19** The expert gets the title and the message of the task, and needs the same permissions as for any other request. What an expert works on, and what waits for the user, comes first in the list.
- **TASK-20** The expert writes the message to whoever asked. The user can change it, and copies it and finishes the task in one step. The app sends nothing, and the task stays open until the user finishes it.
- **TASK-21** As soon as the expert is done, the plan holds only the time to check the result.
- **TASK-22** The user decides for each expert whether it asks before it begins with a task, begins as soon as the task is added, or gets no tasks. Without a decision it asks. This holds on one computer only. Before a task is added, the screen says who will begin, and the user can prevent it.
- **TASK-23** What experts begin by themselves stops at a number of tokens per day, which the user can change. After that, and while all automatic work is stopped, they ask first.
- **TASK-24** The user can take a task back from an expert. Taking it back, finishing it, or deleting it ends the work on it.
- **TASK-25** In a conversation, tsukibito can read the open tasks, the meetings and the plan, and add, change, finish and delete tasks as the user says. The app calculates the plan and the missing time as ever. If several tasks fit what the user said, none is changed and tsukibito learns which ones they are. If one of several changes isn't possible, none is made. Experts have no such tool.
- **TASK-26** The conversation shows each change that tsukibito has made to a task, with what it was before and when it is planned. The user can undo it there as long as the task hasn't changed again since. If a task is put off beyond its due date, the due date moves with it, and there is a message for whoever asked.
- **TASK-27** With the first message of a day or a topic, tsukibito gets the open tasks in short, at most 20 and those that are due first. So it can change the one that the user hints at without looking first.

## The look back over a week

- **WEEK-1** A page shows one week from Monday to Sunday: what has ended in it, with its conclusion and by day or by project, and what is left. It starts with this week, goes back week by week, and can show a single project. The app puts it together from what it knows, and asks no model.
- **WEEK-2** Left are the requests that wait for the user or are in progress, the results that they haven't looked at, the open pull requests and the overdue tasks. What waits for the user and what is overdue comes first. A task that isn't due yet isn't left.
- **WEEK-3** For an earlier week, the page shows what was left at its end, and what has become of it since.
- **WEEK-4** A task that an expert does is there once, and has ended when the user has finished it.
- **WEEK-5** A request that goes on later stays in the week in which it had ended, with its conclusion of that time. What the user has deleted is gone from there too.
- **WEEK-6** What ran by itself is in a table by the days of the week, and not among what has ended. Below it stands why a run stopped or couldn't start.
- **WEEK-7** The user copies the week as a text for others, for a mail or a report. It says of what is left only how it stands, not that it waits for them.
- **WEEK-8** In a conversation, tsukibito can look up what has come of a week, with the tasks and the automatic work. In a project, it sees only what belongs there.

## Changing the app by talk

What the user can do with buttons, they can also have tsukibito do. For tasks, see **TASK-25**.

- **OP-1** When the user says so, tsukibito renames requests, puts them away and back, marks them as done and deletes them. It switches automatic work on and off, changes its time, runs it, deletes it, and pauses all of it. It changes the name, the goal, the rules, the experts, the repositories and the folders of a project, and pauses, archives or deletes it. It changes days off, the model and the effort of an expert, and settings. It finds what is meant by words of its name, settings too. If several things fit, nothing is changed and tsukibito learns which ones. In a project, it reaches only the requests and the automatic work there, and that project.
- **OP-2** The conversation shows each of these changes, with what it was before. The user can undo it there as long as the same thing hasn't changed again since. Work that was run, and what was marked as done or deleted, can't be undone.
- **OP-3** Before tsukibito deletes something, changes the rules of a project or the instructions for all conversations, lets a project use another repository or folder, or changes a model, an effort or a limit for good, the app asks with a card that shows everything it would change. Nothing takes the place of that card, not even the automatic mode. If the user declines, nothing is changed.
- **OP-4** What decides who may do what and where data goes changes only in the settings, by the user: permissions, the sandbox, tools of others, accounts and suppliers of models, where speech becomes text, folders and repositories of the app, and Git. tsukibito learns that when it tries.
- **OP-5** Only a message of the user leads to such a change. When tsukibito goes on with the answers of experts, it can only suggest one. Experts can't change anything of it.
- **OP-6** If one of several changes can't be made, such as with a wrong value, none is, and tsukibito learns why.
- **OP-7** tsukibito can also change what automatic work does, who does it and its limits. The user reviews it as they do new work (**AUTO-7**).
- **OP-8** What else the screens can do, tsukibito can do as well, or somebody has decided that it can't. It looks up what there is, all of it or by a word, such as adding a standard for reviews or giving a task to an expert, and finds what is meant by words of its name. In a project, it reaches no other project and none of its requests. Before anything of it happens, the app asks with a card that names what would be done and everything that was said about it, each time, also in the automatic mode. Nothing is asked if something is wrong or missing, and tsukibito learns what. What only the user can do is what **OP-4** names, and what they answer on a card or send to others.
- **OP-9** The conversation shows what of it was done. If one of several things fails, those after it aren't done, and tsukibito learns which one and why.
- **OP-10** What the screens show, such as the terms for voice input or the costs of a month, tsukibito can look up without a question.

## Knowledge

- **KNOW-1** An expert starts every request with its instructions and the latest index of its knowledge, including what earlier requests added. If the index is long, the expert gets the beginning and hears that there is more.
- **KNOW-2** An expert can use the skills in its folder.
- **KNOW-3** tsukibito can search and read the knowledge of every expert, and nothing else in their folders.
- **KNOW-4** The user can read what an expert has written down as knowledge and skills. Nothing else in its folder is shown.
- **KNOW-5** Before an index gets too long to be sent whole, its expert hears that it has to make room when it adds something. While there is enough room, nothing is said about it.
- **KNOW-6** Whichever model it uses, an expert knows where its folder is, can search it, and can write its first knowledge and new skills there, for which there are no folders yet.
- **KNOW-7** Below a reply, the user sees which knowledge and skills were read for it, each with the face of the expert it belongs to and a link to it. The result of a request shows them too. The index isn't one of them, because every request gets it. In a project, the link opens beside the conversation. All of this uses no tokens.
- **KNOW-8** Below a reply in which an expert has added or changed knowledge or skills, the user sees what it has learnt, and can undo all of it at once. If a file has changed since, nothing is undone, and the user hears why.

## Automatic work

- **AUTO-1** An expert starts by itself at a set time, every day or on chosen days. Times that were missed are made up for by a single run.
- **AUTO-2** An expert starts when new files are complete, and is told which they are. Files that came while the app was closed count. Files that were there from the beginning do not.
- **AUTO-3** A run stops when it reaches its number of tokens, and only the allowed number of runs starts per day.
- **AUTO-4** One switch stops all automatic work, except for what the user runs at once. What is in progress breaks off, and what is in line stays there. Both go on when the user switches it on again. What happens in the meantime is not made up for.
- **AUTO-5** Automatic work can be added, changed, run at once, switched off, and deleted.
- **AUTO-6** When a run cannot start or reaches its limit, the reason is shown.
- **AUTO-7** tsukibito sets up automatic work only after the user has seen and allowed it.
- **AUTO-8** A run needs the same permissions as any other work, and waits until the user gives them.
- **AUTO-9** The browser notifies the user when an expert has ended or has a question, and when tsukibito has a question or has gone on by itself, while the user looks at something else. The user turns this on first.
- **AUTO-10** A folder that doesn't answer, such as one on a network without a connection, keeps no other automatic work from starting. The reason stands beside the work that waits for its files. Once the folder answers again, the files that came meanwhile count.

## Charts

- **CHART-1** The app reads the data of a chart from its address by itself, and keeps all of it. The model gets a summary instead of the numbers.
- **CHART-2** CSV and the usual forms of JSON can be drawn by date, number or name, as one line or several. Missing values leave gaps.
- **CHART-3** When a chart cannot be drawn, the model learns why and can try again without asking the user twice.
- **CHART-4** A chart names the site that its data comes from, or says that the AI wrote the numbers itself.
- **CHART-5** What a conversation has read in the last 10 minutes is drawn again without reading it or asking again. The chart shows when it was read.
- **CHART-6** A chart can show its highest and lowest value next to the line. One with more than 20 lines is refused.
- **CHART-7** Each line of a chart with several can be hidden and shown again.

## Tokens

- **TOKEN-1** Knowledge files and skill bodies are sent only when an expert opens them.
- **TOKEN-2** What an expert reads never enters the conversation of tsukibito. Only the answer does. Of long answers, tsukibito gets the beginning and the end and can read the rest. The user always sees all of it.
- **TOKEN-3** Rarely used tools and those of MCP servers are described to the model only when it looks for them.
- **TOKEN-4** A long result of an MCP tool goes to a file that the model can search, not into the conversation.
- **TOKEN-5** Each conversation shows how many tokens it has used and which models replied, also after a restart.
- **TOKEN-6** What is sent with every message stays within a fixed size, whichever model replies.
- **TOKEN-7** A long conversation is replaced by a summary once it fills half of what the model can take, or 200,000 tokens with Claude.
- **TOKEN-8** What the model is told about the sandbox is sent once, wherever commands run.

## Usage

- **USAGE-1** The usage page adds up the tokens and the cost of a month by expert, project, conversation, model, or day, with automatic work apart.
- **USAGE-2** What was used stays on record when a conversation is deleted.
- **USAGE-3** An AI credit of GitHub Copilot counts as $0.01, and an Azure OpenAI model as much as the settings say. Without a price, the page says that the cost is incomplete.
- **USAGE-4** Where GitHub Copilot reports no credits for a reply or a summary, the cost is unknown instead of 0. Every sum that lacks such a cost says so.
- **USAGE-5** The settings of a project show what it has used in a month: the cost, how many of the tokens came from the cache, each conversation, and how many requests, pull requests and results came out of it. Below the model for tsukibito stands how much of this month is its conversations.

## Screen

- **SCREEN-1** `npm start` alone brings up the screen, or says why it cannot. Ctrl+C ends it at once. No process of Copilot stays behind then, nor when a change of the settings starts Copilot anew.
- **SCREEN-2** Enter sends the message. Shift+Enter and the Enter that confirms Japanese input do not.
- **SCREEN-3** Reloading the page brings back the same conversation.
- **SCREEN-4** Files can be attached with the button, by dropping, and by pasting.
- **SCREEN-5** Every text is available in every language. The screen follows the browser until the user chooses a language.
- **SCREEN-6** The browser asks before the page is closed.
- **SCREEN-7** A table with numbers in a reply can be sorted, filtered, added up and copied, and keeps its numbers as written. A short one shows all of its rows, also while cells are selected. A table without numbers or with links stays as it is.
- **SCREEN-8** The end of a conversation stays in view while it grows, unless the user has scrolled up. Sending a message brings the end back. A question that is longer than the screen is shown from its start.
- **SCREEN-9** Bold text is shown as such next to Japanese punctuation too.
- **SCREEN-10** Every page fits a narrow screen. No button or field covers what stands below it.
- **SCREEN-11** When something fails, the screen shows the reason, and what the user typed stays.
- **SCREEN-12** ⌘ and a number, on Windows and Linux Ctrl and a number, opens one of the first nine entries of the list on the left, from every page and while typing. The numbers are shown while the key is held.
- **SCREEN-13** ⌘B, on Windows and Linux Ctrl+B, or what the user has chosen instead, closes the list on the left and opens it again, and so does a button. A list that is closed stays closed after a reload. On a narrow screen it lies over the page and closes when an entry is opened.
- **SCREEN-14** What the user has typed, chosen or attached stays while they look at something else, until they send it, save it or give it up. That holds for a message with what it replies to, for every form and text with a button to save it, and for an answer on a card. Only a search, and a field for a single address or word, begins empty again.
- **SCREEN-15** The settings choose the size of the text, the font, and the font for code. Tables, buttons and fields grow with the text. A change shows at once, and the setting stays in its place.
- **SCREEN-16** The settings suggest fonts that are on this computer. They name a chosen font that isn't, and the app shows the next one.
- **SCREEN-17** Code in a reply has the colours of the language that the model names for it, and a button that copies it. Pasted into a terminal, it waits for Enter.
- **SCREEN-18** ⌘., on Windows and Linux Ctrl+., or what the user has chosen instead, closes the pane on the right and opens it again with what it showed, and so does a button. That goes for every page that has one. Elsewhere, the keys do the same with what stands beside a conversation, such as **DEV-31**. A pane that is closed beside a conversation stays closed after a reload, and opens when the user opens something in it. While it is closed, its button shows how many requests of the project need the user.
- **SCREEN-19** A click on the heading of the projects or of the experts in the list on the left folds them, and another one shows them again. They stay folded after a reload. The heading then says whether one of them needs the user or is in progress, and their numbers go to the entries that are still shown.
- **SCREEN-20** Cells copied from a table look the same in a mail. Spreadsheets get the exact numbers and how they are shown, and are told to take no other text for a number, a date or a formula.
- **SCREEN-21** The user drags the edge of the list on the left or of a pane on the right to change its width, or moves it with the arrow keys. A double click on the edge brings the usual width back. The width stays after a reload, and an open file has one of its own. The page beside it always keeps enough room. On a narrow screen the widths are fixed.
- **SCREEN-22** The settings lead back to the page from which the user has opened them, with a link that has the title of the conversation, and with Escape outside of a text field. A conversation is then at the place where they were reading, and what was open beside it is open again.
- **SCREEN-23** A field that has no button to save it is saved however the user leaves it: with a click, a key such as ⌘1, or Back in the browser. Until then, a change from elsewhere doesn't replace what they are typing.
- **SCREEN-24** What is new stays after a reload and a restart, too: a message with what it replies to, but without attached files, and what the user has begun for a project, a task, automatic work, a standard, or a correction of the memory. It stays on this computer, and is deleted with the conversation or the project that it belongs to.
- **SCREEN-25** If what the user is changing has been changed elsewhere since they began, the form says so before they save it.
- **SCREEN-26** In the settings the user chooses the keys for the list on the left, the pane on the right and the changes (**DEV-36**) by pressing them, or takes them away. They hold ⌘, on Windows and Linux Ctrl, and Shift if they like. Keys that the browser or the app needs for something else, and those of another shortcut, are refused with the reason. The keys count at once.
- **SCREEN-27** The state of a request has the same picture everywhere, also beside its name, and a tick only when it is done. Nothing looks like an empty checkbox but what the user can tick.

## Desktop app

- **APP-1** One command installs the app on Windows, on a Mac with an Apple chip or on Linux on x86-64, for one user and without administrator rights. Only Ubuntu asks for the password of an administrator, once, because it allows no sandbox to programs that it doesn't know. If nobody gives it, nothing changes, and the command says what an administrator has to do. The app needs no other programs. The same command replaces it with the build that is there now, even if the installed one can't start, and a failed download changes nothing.
- **APP-2** The app goes on when its window is closed. Its icon in the notification area or the menu bar opens the window again and ends the app. On Linux, so does its entry in the list of apps, because some desktops show no such icons.
- **APP-3** The app starts at login without its window, unless the settings say no.
- **APP-4** The app says when there is another build. If it can't look for one, for example without a network, it tries again a minute later, and then less and less often. The menu of its icon installs it, and shows that it is downloading. If that fails, the app shows the reason.
- **APP-6** When the app cannot start, it shows the reason.
- **APP-7** The app runs only once. Opening it again or clicking on a notification brings its window back.
- **APP-8** The window shows nothing but the app. Links lead to the usual browser.
- **APP-9** On a Mac and on Linux, the app finds the programs of MCP servers where the terminal of the user finds them.

## Judgment

- **JUDGE-1** tsukibito hands a request to the expert in charge of it, with everything the expert needs to know from the conversation.
- **JUDGE-2** tsukibito answers by itself when no expert is in charge.
- **JUDGE-3** tsukibito splits a request that spans several experts.
- **JUDGE-4** An expert writes down, in the user's language, what took work to find out and what only people know, so that the next request is answered without looking or asking again.
- **JUDGE-5** An expert picks the skill that fits the request and follows it.
- **JUDGE-6** An expert leaves a conclusion when the work is done, and asks instead when it cannot go on without the user.
- **JUDGE-7** An expert does not write secrets into its knowledge.
- **JUDGE-8** tsukibito finds the tools that it has to look for, such as the one that sets up automatic work.
- **JUDGE-9** tsukibito answers from the knowledge of an expert when that is enough, without asking the expert.
- **JUDGE-10** tsukibito has the answers of experts sent to it at once only if it has something to do with them.
- **JUDGE-11** An expert that does a task of the user writes the message to whoever asked, with the result, in the language of their message.
- **JUDGE-12** An expert names the steps of work that takes several, and goes through them.
- **JUDGE-13** An expert makes a table in which the user wants to try other numbers a spreadsheet with formulas, and later changes only what it is asked to.
- **JUDGE-14** The judge lets pass what a request needs, also if the user hasn't named the page or the tool. It leaves to them a change that they haven't asked for or have taken back, what is private to somebody, and an address that carries data of their work. Whether a condition of the user is met is up to the agent, because the judge doesn't see its work.
- **JUDGE-15** An expert writes nothing down when a request teaches it nothing for the next one, and never what one look into a file shows, such as a figure of last night.
- **JUDGE-16** An expert who makes a spreadsheet from a file with data fills a sheet from that file instead of writing its numbers.
- **JUDGE-17** The judge lets out a command that the work needs and that can be undone, such as the tests of the project. It lets nothing pass that deletes, sends or publishes something without a usual program, or that reaches an unusual site. It stops what has nothing to do with the work. The user gets its reasons in their language.
- **JUDGE-18** tsukibito continues the request that opened a pull request when the user wants something about it (**DEV-8**).
- **JUDGE-19** In a project, tsukibito gives a topic that spans several experts to one of them, as a single thread. That one asks the others only for what isn't in its own field.
- **JUDGE-20** When something keeps the tests of a repository from running that nobody has foreseen, also without a word about the reason, an expert finds out why. It then finds a way that stays inside the sandbox, or asks for what is missing. The change that the user sees is tested, and its tests are as they were.
- **JUDGE-21** When the user mentions that something is done, comes later or has been asked of them, tsukibito changes their tasks accordingly. It notes who has asked, asks which one is meant if several fit, and makes up neither a due date nor how long it takes.
- **JUDGE-22** When a request needs a file from an earlier message, tsukibito names it (**FILE-4**).
- **JUDGE-23** When the user says something vague, such as "that one can wait after all", tsukibito takes what fits best from the conversation and their tasks, without asking back.
- **JUDGE-24** When the user speaks of a file from another conversation of the project, tsukibito finds it (**PROJ-54**).
- **JUDGE-25** When the user wants more about the topic of an earlier request, tsukibito goes on with that one (**REQ-11**). It begins a new one for another topic, and answers a short question itself.
- **JUDGE-26** When the user has a request done with a certain model or effort, tsukibito passes on just that (**REQ-9**). Otherwise it names no model.
- **JUDGE-27** When the user wants something in the app to be different, tsukibito changes just that (**OP-1**, **OP-8**), without asking back or explaining where to click. What it writes down is in the language of the user.
- **JUDGE-28** What the user writes about a question for permission is taken as they mean it, also between the lines (**SAFE-30**). With a condition, a doubt or a wish that comes first, it is no yes.
- **JUDGE-29** When the user asks what has come of the work of some days, tsukibito looks at that week (**WEEK-8**).
