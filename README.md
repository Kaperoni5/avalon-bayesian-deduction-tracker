# avalon-bayesian-deduction-tracker
A hidden-state inference and world-elimination engine and tracker for the social deduction game resistance avalon with a chrome extension for the proavalon.com.

This project consists of:
- A Chrome extension that captures in-game events and overlays information
- A local Python server that processes game state and maintains possible world configurations

# Overview

The system tracks player actions (claims, cards, mission outcomes, and player interactions) and maintains a continuously updated set of possible hidden-role assignments.

The Chrome extension sends game events to a local server, which performs world elimination and returns updated inference data.
