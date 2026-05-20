# \# Avalon Bayesian Deduction Tracker

# 

# A hidden-state inference and world-elimination engine and tracker for the social deduction game \*Resistance: Avalon\*, with a Chrome extension for proavalon.com.

# 

# This project consists of:

# \- A Chrome extension that captures in-game events and overlays information

# \- A local Python server that processes game state and maintains possible world configurations

# 

# \---

# 

# \# Overview

# 

# The system tracks player actions (claims, cards, mission outcomes, and player interactions) and maintains a continuously updated set of possible hidden-role assignments.

# 

# The Chrome extension sends game events to a local server, which performs world elimination and returns updated inference data.

# 

# \---

# 

# \# Visuals

# 

# \## Player Detection System

# !\[Player Detection](assets/player-detection.png)

# 

# \## Quick Read Buttons

# !\[Quick Read Buttons](assets/quick-read-buttons.png)

# 

# \---

# 

# \# How It Works

# 

# \- Each game event is captured by the Chrome extension

# \- Events are sent to a local Python server

# \- The server maintains a set of all valid role configurations (“worlds”)

# \- Invalid worlds are eliminated as new information arrives

# \- Remaining worlds represent all possible hidden game states

# 

# \---

# 

# \# Components

# 

# \### Chrome Extension

# \- Event capture from proavalon.com

# \- UI overlay for player information

# \- Quick-access inference tools

# 

# \### Backend Server

# \- Processes incoming events

# \- Maintains world state space

# \- Runs elimination logic

# 

# \---

# 

# \# Notes

# 

# \- Runs locally (no external deployment required)

# \- Requires Python server running while using extension

# \- Extension must be loaded in Chrome developer mode

