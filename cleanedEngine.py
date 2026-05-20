from dataclasses import dataclass, field
from itertools import permutations
import itertools

_id_counter = itertools.count()

ROLES = ["Merlin", "Percival", "Lover", "Lover", "VT", "VT",
         "Morgana", "Mordred", "Oberon", "Assassin"]

ALIGNMENT = {
    "Merlin": "Res", "Percival": "Res", "Lover": "Res", "VT": "Res",
    "Morgana": "Spy", "Mordred": "Spy", "Oberon": "Spy", "Assassin": "Spy"
}

def generate_worlds(names: list[str]) -> list[dict]:
    worlds = []
    for perm in set(permutations(ROLES)):
        worlds.append(dict(zip(names, perm)))
    return worlds


# ── Constraint Classes ─────────────────────────────────────────────────────────

@dataclass
class And:
    constraints: list
    def __call__(self, world): return all(c(world) for c in self.constraints)
    def __repr__(self): return f"AND({', '.join(str(c) for c in self.constraints)})"

@dataclass
class Or:
    constraints: list
    def __call__(self, world): return any(c(world) for c in self.constraints)
    def __repr__(self): return f"OR({', '.join(str(c) for c in self.constraints)})"

@dataclass
class Not:
    constraint: any
    def __call__(self, world): return not self.constraint(world)
    def __repr__(self): return f"NOT({self.constraint})"

@dataclass
class Implies:
    antecedent: any
    consequent: any
    def __call__(self, world): return not self.antecedent(world) or self.consequent(world)
    def __repr__(self): return f"({self.antecedent} → {self.consequent})"

@dataclass
class IsRole:
    player: str
    role: str
    def __call__(self, world): return world[self.player] == self.role
    def __repr__(self): return f"{self.player} is {self.role}"

@dataclass
class IsAlignment:
    player: str
    alignment: str
    def __call__(self, world): return ALIGNMENT[world[self.player]] == self.alignment
    def __repr__(self): return f"{self.player} is {self.alignment}"

@dataclass
class AtLeastXAlignment:
    players: list[str]
    x: int
    alignment: str
    def __call__(self, world): return sum(ALIGNMENT[world[p]] == self.alignment for p in self.players) >= self.x
    def __repr__(self): return f"≥{self.x} {self.alignment} among {self.players}"

@dataclass
class ExactlyOneIs:
    players: list[str]
    role: str
    def __call__(self, world): return sum(world[p] == self.role for p in self.players) == 1
    def __repr__(self): return f"exactly 1 {self.role} among {self.players}"


# ── GameState ──────────────────────────────────────────────────────────────────

class GameState:
    def __init__(self, names: list[str]):
        self.names = names
        self.all_worlds = generate_worlds(names)
        self.hard_constraints: list = []
        self.player_masks: dict[str, list] = {name: [] for name in names}

    # ── constraint management ──────────────────────────────────────────────────

    def _make_label(self, label):
        return label if label is not None else f"_auto_{next(_id_counter)}"

    def add_hard(self, constraint, label: str = None):
        self.hard_constraints.append((self._make_label(label), constraint))

    def add_soft(self, player: str, constraint, label: str = None):
        if player not in self.player_masks:
            raise ValueError(f"Unknown player: {player}")
        self.player_masks[player].append((self._make_label(label), constraint))

    def remove_hard(self, label: str):
        before = len(self.hard_constraints)
        self.hard_constraints = [(l, c) for l, c in self.hard_constraints if l != label]
        if len(self.hard_constraints) == before:
            raise ValueError(f"No hard constraint with label: '{label}'")

    def remove_soft(self, player: str, label: str):
        if player not in self.player_masks:
            raise ValueError(f"Unknown player: {player}")
        before = len(self.player_masks[player])
        self.player_masks[player] = [(l, c) for l, c in self.player_masks[player] if l != label]
        if len(self.player_masks[player]) == before:
            raise ValueError(f"No soft constraint '{label}' for player: '{player}'")

    # ── world views ───────────────────────────────────────────────────────────

    def _filter(self, worlds, constraints):
        # constraints is now a list of (label, callable) tuples
        return [w for w in worlds if all(c(w) for _, c in constraints)]

    def possible_worlds(self) -> list[dict]:
        """All worlds surviving hard constraints — the shared ground truth."""
        return self._filter(self.all_worlds, self.hard_constraints)

    def worlds_from_pov(self, player: str) -> list[dict]:
        """Hard constraints + player always knows they are Res + their soft mask."""
        if player not in self.player_masks:
            raise ValueError(f"Unknown player: {player}")
        # every player knows their own alignment is Res from their own POV
        self_res = [('__self_res__', IsAlignment(player, 'Res'))]
        return self._filter(self.possible_worlds(), self_res + self.player_masks[player])

    # ── probability helpers ────────────────────────────────────────────────────

    def alignment_probs(self, worlds: list[dict]) -> dict[str, float]:
        """Spy probability per player across a given set of worlds."""
        if not worlds:
            return {name: 0.0 for name in self.names}
        return {
            name: sum(ALIGNMENT[w[name]] == "Spy" for w in worlds) / len(worlds)
            for name in self.names
        }

    def role_probs(self, worlds: list[dict]) -> dict[str, dict[str, float]]:
        """Probability of each role per player across a given set of worlds."""
        if not worlds:
            return {name: {r: 0.0 for r in ROLES} for name in self.names}
        return {
            name: {
                role: sum(w[name] == role for w in worlds) / len(worlds)
                for role in set(ROLES)
            }
            for name in self.names
        }

    # ── display ───────────────────────────────────────────────────────────────

    def summary(self, pov: str = None):
        if pov:
            worlds = self.worlds_from_pov(pov)
            label = f"{pov}'s view"
        else:
            worlds = self.possible_worlds()
            label = "Hard info (shared view)"

        probs = self.alignment_probs(worlds)
        print(f"\n── {label} ({len(worlds)} worlds) ──")
        for name in self.names:
            bar = "█" * int(probs[name] * 20)
            print(f"  {name:<10} spy prob: {probs[name]:.1%}  {bar}")

    def constraint_summary(self):
        print(f"\n── Constraints ──")
        print(f"  Hard ({len(self.hard_constraints)}):")
        for label, c in self.hard_constraints:
            print(f"    [{label}] {c}")
        for name in self.names:
            masks = self.player_masks[name]
            if masks:
                print(f"  {name}'s mask ({len(masks)}):")
                for label, c in masks:
                    print(f"    [{label}] {c}")
