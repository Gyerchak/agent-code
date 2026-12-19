---
title: Agent best practices
summary: Simple workflows, direct evidence and incremental changes
---

The user values these practices from Anthropic's guidance on agents and tools.

- Simple workflows, with extra agents or frameworks where the benefits are clear.
- Exploration and planning before implementation, followed by small steps with feedback from the environment.
- Evidence from permitted checks such as a build, tests, static checks or a screenshot. For long unattended tasks, a fresh review of the diff is valuable.
- Targeted searches and delegated research that keep the main context focused.
- A small set of documented tools with concise output, absolute paths and actionable errors. Command-line clients such as gh and aws are familiar choices.
- Incremental commits with clear messages and a clean working tree.
- Sandboxing and user checkpoints around risky autonomous work.
