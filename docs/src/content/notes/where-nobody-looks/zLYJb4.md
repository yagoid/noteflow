# Where it comes from

## A prompt for finding gaps

This skill started out as a prompt. I wrote it to send agents to study platforms one by one and look for where my app could reach the right people. I asked them not to bring me what any blog already says, but to understand the platform better than the people who use it every day and find what nobody had seen.

Using it, I realized the valuable part was not what it said about platforms. It was the way of looking. That way of looking works just as well for an API, for a set of regulations or for a problem that has been stuck for a month.

So I took out everything about my own case and left the way of thinking. The sentences are almost the same as in the original prompt.

## What I checked it against

Before publishing it I looked for which methods have something behind them, to strengthen the text with what is backed up and not only with what had worked for me. This is what I added and where it comes from:

- **Checking means testing against the system, not rereading what you thought.** Two papers find that a model critiquing itself does not improve, and sometimes gets worse; with an external check it does improve. [Stechly, Valmeekam and Kambhampati](https://arxiv.org/abs/2402.08115) · [Huang et al.](https://arxiv.org/abs/2310.01798)
- **Look for what would kill the idea.** Models tend to propose tests that confirm their hypothesis. Asking them for counterexamples raises the success rate from 42% to 56% on average in the task they measured. [Failing to Falsify](https://arxiv.org/abs/2604.02485)
- **Write down first what anyone would do, and leave it out.** A model's ideas resemble each other a lot, and how you ask for them changes how much. [Meincke, Mollick and Terwiesch](https://arxiv.org/abs/2402.01727) · [Si, Yang and Hashimoto](https://arxiv.org/abs/2409.04109)
- **Order by what is checked, not by how good it sounds.** The second of those papers also finds that models fail at evaluating their own ideas.
- **Go to the source and do not count the same one twice.** Anthropic's team says its research agents preferred pages built to rank in search engines over authoritative sources, and that starting wide and narrowing down afterwards helped. [How we built our multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system)
- **Ask what whoever wrote the rule took for granted.** It is what Bruce Schneier calls the security mindset: thinking about how things can be made to fail. [The Security Mindset](https://www.schneier.com/blog/archives/2008/03/the_security_mi_1.html)
- **Look at the tedious part.** Paul Graham calls it *schlep blindness*: we do not see the ideas that come with heavy work, which is why they are free. [Schlep Blindness](https://www.paulgraham.com/schlep.html)
- **Say how long the window will last.** Every channel wears out with use. [The Law of Shitty Clickthroughs](https://andrewchen.com/the-law-of-shitty-clickthroughs/), by Andrew Chen.

What I did not find: anyone independent who has measured a prompt like this one and can say how much it improves things. What exists measures separate pieces, almost always in lab tasks. Take it for what it is: a text that works for me, strengthened with what has been published.

## The examples

The Hawkers one was in the original prompt and I tell it as I know it.

I added the Brawn GP one so the skill would not look like a marketing thing. In 2009 three teams, Brawn among them, fitted a double diffuser their rivals considered illegal. The FIA's court of appeal rejected the protests, Brawn won both titles, and in early 2010 the teams agreed to ban it from 2011 ([Autosport](https://www.autosport.com/f1/news/double-diffusers-banned-from-2011-4434892/4434892/)). I like it because it teaches both things at once: that reading the rule as it is written can be worth a championship, and that the window closes.

## If you improve it

Change it. If your field has a better example, put it in. And if you try it and it finds something, or finds nothing, I would like to know.
