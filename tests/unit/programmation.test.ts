// Étape 7 : programmation (phase 3e).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { reinitialiserDepuis, validerProjet, type Projet } from "../../src/lib/projet.ts";
import {
  bibliothequesProbables,
  brochesProgramme,
  carteProgrammable,
  construireInviteProgramme,
  controlesProgrammation,
  enregistrerProgramme,
  lireReponseProgramme,
  nomCroquis,
  programmeTest,
} from "../../src/lib/programmation.ts";

const lire = (f: string): Projet => JSON.parse(readFileSync(new URL(`../../exemples/${f}`, import.meta.url), "utf8")) as Projet;
const REVEIL = "exemple-3-reveil-lever-de-soleil.json";

test("carte programmable : le Nano du réveil, rien pour les circuits sans microcontrôleur", () => {
  assert.equal(carteProgrammable(lire(REVEIL))?.type, "nano");
  assert.equal(carteProgrammable(lire("exemple-1-temoin-led.json")), undefined);
  assert.equal(carteProgrammable(lire("exemple-2-thermostat-ventilateur.json")), undefined);
});

test("broches lues sur le schéma : rôle, pull-up des boutons à la masse, ruban derrière sa résistance", () => {
  const br = brochesProgramme(lire(REVEIL));
  const par = new Map(br.map((b) => [b.broche, b]));
  assert.equal(par.get("D6")?.role, "ruban");
  assert.equal(par.get("D6")?.constante, "PIN_RUBAN");
  assert.equal(par.get("D9")?.role, "son");
  for (const d of ["D4", "D5", "D7"]) {
    assert.equal(par.get(d)?.role, "entree");
    assert.equal(par.get(d)?.pullup, true);
  }
  assert.equal(par.get("A4")?.role, "i2c");
  assert.equal(par.get("D2")?.role, "afficheur");
  assert.ok(!par.has("D0") && !par.has("D13"), "broches libres absentes");
  assert.deepEqual(bibliothequesProbables(lire(REVEIL)).map((b) => b.inclure), ["Adafruit_NeoPixel.h", "RTClib.h", "TM1637Display.h"]);
});

test("test de vie : sans bibliothèque, constantes du schéma, boutons en INPUT_PULLUP", () => {
  const code = programmeTest(lire(REVEIL))!;
  assert.match(code, /const uint8_t PIN_RUBAN = 6;/);
  assert.match(code, /pinMode\(PIN_BTN_STOP, INPUT_PULLUP\);/);
  assert.match(code, /void setup\(\)/);
  assert.match(code, /void loop\(\)/);
  assert.doesNotMatch(code, /#include/);
  assert.equal(nomCroquis(lire(REVEIL)), "fablab_riviera_reveil_lever_de_soleil");
});

test("invite et réponse de Claude : code gardé, bibliothèques lues, broche fausse signalée", () => {
  const p = lire(REVEIL);
  const invite = construireInviteProgramme(p);
  assert.match(invite, /PIN_BTN_REGLAGE = 4 \(D4\)/);
  assert.match(invite, /lever de soleil/);
  const bon = "Voici le programme.\n```cpp\nconst uint8_t PIN_AFF_CLK = 2;\nconst uint8_t PIN_AFF_DIO = 3;\nconst uint8_t PIN_BTN_REGLAGE = 4;\nconst uint8_t PIN_BTN_PLUS = 5;\nconst uint8_t PIN_RUBAN = 6;\nconst uint8_t PIN_BTN_STOP = 7;\nconst uint8_t PIN_BUZZER = 9;\nvoid setup() {}\nvoid loop() {}\n```\nBibliothèques : Adafruit NeoPixel, RTClib, TM1637\nComment tester : appuie sur réglage.";
  const r = lireReponseProgramme(p, bon);
  assert.equal(r.ok, true);
  assert.deepEqual(r.bibliotheques, ["Adafruit NeoPixel", "RTClib", "TM1637"]);
  assert.deepEqual(r.avertissements, []);
  const faux = lireReponseProgramme(p, bon.replace("PIN_RUBAN = 6", "PIN_RUBAN = 8"));
  assert.ok(faux.avertissements.some((a) => /PIN_RUBAN vaut 8/.test(a)));
  assert.equal(lireReponseProgramme(p, "pas de code").ok, false);
  enregistrerProgramme(p, r.code!, r.bibliotheques, "ia", new Date("2026-12-12T20:00:00Z"));
  assert.equal(validerProjet(p).valide, true);
  assert.equal(controlesProgrammation(p).length, 3 + p.besoins.fonctions.length);
  reinitialiserDepuis(p, "programmation");
  assert.equal(p.programme, undefined);
});

test("programme copié seul (sans la réponse autour) : accepté, bibliothèques lues dans le commentaire", () => {
  const p = lire(REVEIL);
  const code = "/*\n  Réveil\n  Bibliothèques à installer : Adafruit NeoPixel, RTClib\n*/\nconst uint8_t PIN_RUBAN = 6;\nvoid setup() {}\nvoid loop() {}";
  const r = lireReponseProgramme(p, code);
  assert.equal(r.ok, true);
  assert.equal(r.code, code);
  assert.deepEqual(r.bibliotheques, ["Adafruit NeoPixel", "RTClib"]);
  assert.equal(r.conseils, "");
  assert.equal(lireReponseProgramme(p, "Voici le programme.").ok, false);
});
