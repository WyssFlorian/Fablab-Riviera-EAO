import { test } from "node:test";
import assert from "node:assert/strict";
import { numeroPR, versionDepuisMessages, PR_VERSION_2 } from "../../scripts/version.mjs";

test("version : numéro de la dernière PR fusionnée (fusion classique)", () => {
  const messages = ["Merge pull request #10 from WyssFlorian/claude/branche\n\nSecteur 230 V", "Secteur 230 V : correctif", "Merge pull request #9 from WyssFlorian/x"];
  assert.equal(versionDepuisMessages(messages), "V.1.10");
});

test("version : fusion « squash » avec (#12) dans le titre", () => {
  assert.equal(numeroPR(["Affiche la version (#12)\n\nDétails (#3) dans le corps"]), 12);
});

test("version : commits pas encore fusionnés ignorés, sinon version de développement", () => {
  assert.equal(versionDepuisMessages(["Travail en cours", "Merge pull request #4 from a/b"]), "V.1.4");
  assert.equal(versionDepuisMessages(["Premier commit"]), "V.2.dev");
});

test("version 2 : la PR de la 2.0 donne V.2.0, les suivantes V.2.1, V.2.2…", () => {
  assert.equal(versionDepuisMessages([`Merge pull request #${PR_VERSION_2} from a/b`]), "V.2.0");
  assert.equal(versionDepuisMessages([`Merge pull request #${PR_VERSION_2 + 2} from a/b`]), "V.2.2");
});

test("version : une PR plus ancienne fusionnée en dernier ne fait pas reculer la version", () => {
  const messages = ["Merge pull request #109 from a/b", "Merge pull request #113 from a/c", "Merge pull request #111 from a/d"];
  assert.equal(versionDepuisMessages(messages), "V.2.30");
});
