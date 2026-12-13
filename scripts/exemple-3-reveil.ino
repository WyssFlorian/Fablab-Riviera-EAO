// Réveil lever de soleil – Fablab-Riviera (exemple Arduino Nano, licence CC BY-SA 4.0)
// Programme de l'exemple 3 : broches reprises du schéma (étape 3), commentaires pour débutant·es.
// Bibliothèques : Adafruit NeoPixel ; RTClib (Adafruit) ; TM1637 (Avishay Orpaz)

#include <Wire.h>
#include <EEPROM.h>
#include <RTClib.h>
#include <TM1637Display.h>
#include <Adafruit_NeoPixel.h>

// ---------- broches (lues sur le schéma, ne pas changer sans refaire le schéma) ----------
const uint8_t PIN_AFF_CLK = 2;      // afficheur TM1637, CLK
const uint8_t PIN_AFF_DIO = 3;      // afficheur TM1637, DIO
const uint8_t PIN_BTN_REGLAGE = 4;  // bouton « réglage » vers la masse
const uint8_t PIN_BTN_PLUS = 5;     // bouton « plus » vers la masse
const uint8_t PIN_RUBAN = 6;        // ruban WS2812B (par la résistance R1 de 330 Ω)
const uint8_t PIN_BTN_STOP = 7;     // bouton « arrêt du réveil » vers la masse
const uint8_t PIN_BUZZER = 9;       // buzzer piézo passif
// Module horloge DS3231 sur le bus I2C : A4 (SDA) et A5 (SCL), adresse 0x68.

// ---------- réglages (à confirmer à l'essai) ----------
const uint8_t NB_LED = 30;                 // nombre de LED du ruban (à confirmer)
const uint8_t LUMINOSITE_MAX = 120;        // sur 255 : 30 LED en blanc ≈ 1 A, sous les 2 A du bloc (à confirmer)
const uint16_t DUREE_LEVER_MIN = 30;       // le lever de soleil commence 30 minutes avant le réveil
const uint16_t DUREE_SONNERIE_MIN = 5;     // la sonnerie s'arrête seule après 5 minutes
const uint8_t LUMINOSITE_AFFICHEUR = 4;    // 0 à 7

RTC_DS3231 horloge;
TM1637Display afficheur(PIN_AFF_CLK, PIN_AFF_DIO);
Adafruit_NeoPixel ruban(NB_LED, PIN_RUBAN, NEO_GRB + NEO_KHZ800);

// modes de réglage : on passe de l'un à l'autre avec le bouton « réglage »
enum Mode { HEURE, REGLE_HEURES, REGLE_MINUTES, REGLE_REVEIL_H, REGLE_REVEIL_M };
Mode mode = HEURE;
uint8_t reveilH = 7, reveilM = 0;   // heure du réveil, gardée dans l'EEPROM
bool sonnerie = false;              // le buzzer sonne
bool arreteAujourdhui = false;      // réveil coupé par le bouton « arrêt »
unsigned long debutSonnerie = 0;

// ---------- boutons avec anti-rebond (appuyé = LOW grâce à INPUT_PULLUP) ----------
struct Bouton {
  uint8_t broche;
  bool etat;
  unsigned long depuis;
};
Bouton btnReglage = {PIN_BTN_REGLAGE, HIGH, 0};
Bouton btnPlus = {PIN_BTN_PLUS, HIGH, 0};
Bouton btnStop = {PIN_BTN_STOP, HIGH, 0};

// Rend vrai une seule fois quand on appuie (après 30 ms de stabilité).
bool appui(Bouton &b) {
  bool lu = digitalRead(b.broche);
  if (lu != b.etat && millis() - b.depuis > 30) {
    b.etat = lu;
    b.depuis = millis();
    return lu == LOW;
  }
  return false;
}

void lireReveil() {
  reveilH = EEPROM.read(0);
  reveilM = EEPROM.read(1);
  if (reveilH > 23 || reveilM > 59) {  // EEPROM vide : 7 h 00 par défaut
    reveilH = 7;
    reveilM = 0;
  }
}

void garderReveil() {
  EEPROM.update(0, reveilH);
  EEPROM.update(1, reveilM);
}

// Couleur du lever de soleil : t va de 0 (nuit) à 1000 (réveil) ; rouge sombre, orange, puis blanc chaud.
uint32_t couleurLever(uint16_t t) {
  uint8_t r, v, b;
  if (t < 400) {          // rouge sombre qui monte
    r = map(t, 0, 400, 10, 180); v = 0; b = 0;
  } else if (t < 750) {   // orange
    r = map(t, 400, 750, 180, 255); v = map(t, 400, 750, 0, 110); b = 0;
  } else {                // blanc chaud
    r = 255; v = map(t, 750, 1000, 110, 200); b = map(t, 750, 1000, 0, 90);
  }
  return ruban.Color(r, v, b);
}

void afficherRuban(uint32_t c) {
  for (uint8_t i = 0; i < NB_LED; i++) ruban.setPixelColor(i, c);
  ruban.show();
}

void setup() {
  Serial.begin(9600);
  pinMode(PIN_BTN_REGLAGE, INPUT_PULLUP);
  pinMode(PIN_BTN_PLUS, INPUT_PULLUP);
  pinMode(PIN_BTN_STOP, INPUT_PULLUP);
  pinMode(PIN_BUZZER, OUTPUT);
  afficheur.setBrightness(LUMINOSITE_AFFICHEUR);
  ruban.begin();
  ruban.setBrightness(LUMINOSITE_MAX);  // limite le courant du ruban
  ruban.show();                          // tout éteint
  if (!horloge.begin()) {
    Serial.println("Module horloge DS3231 introuvable : vérifie les fils SDA (A4) et SCL (A5).");
    afficheur.showNumberDec(0, true);
  }
  if (horloge.lostPower()) horloge.adjust(DateTime(F(__DATE__), F(__TIME__)));  // pile neuve : heure du téléversement
  lireReveil();
  Serial.println("Réveil lever de soleil prêt.");
}

void loop() {
  DateTime maintenant = horloge.now();
  int minutesJour = maintenant.hour() * 60 + maintenant.minute();
  int minutesReveil = reveilH * 60 + reveilM;

  // ----- boutons -----
  if (appui(btnReglage)) mode = (Mode)((mode + 1) % 5);
  if (appui(btnPlus)) {
    uint8_t h = maintenant.hour(), m = maintenant.minute();
    if (mode == REGLE_HEURES) horloge.adjust(DateTime(maintenant.year(), maintenant.month(), maintenant.day(), (h + 1) % 24, m, 0));
    if (mode == REGLE_MINUTES) horloge.adjust(DateTime(maintenant.year(), maintenant.month(), maintenant.day(), h, (m + 1) % 60, 0));
    if (mode == REGLE_REVEIL_H) { reveilH = (reveilH + 1) % 24; garderReveil(); }
    if (mode == REGLE_REVEIL_M) { reveilM = (reveilM + 1) % 60; garderReveil(); }
  }
  if (appui(btnStop)) {
    sonnerie = false;
    arreteAujourdhui = true;
    noTone(PIN_BUZZER);
    afficherRuban(0);
  }

  // ----- lever de soleil : les 30 minutes avant le réveil (passage de minuit compris) -----
  int avant = (minutesReveil - minutesJour + 1440) % 1440;  // minutes jusqu'au réveil
  if (avant == 0 && maintenant.second() == 0 && !sonnerie && !arreteAujourdhui) {
    sonnerie = true;
    debutSonnerie = millis();
  }
  if (avant > DUREE_LEVER_MIN && !sonnerie) arreteAujourdhui = false;  // prêt pour le lendemain
  if (!arreteAujourdhui) {
    if (sonnerie) afficherRuban(couleurLever(1000));
    else if (avant > 0 && avant <= DUREE_LEVER_MIN) {
      long ecoule = (long)(DUREE_LEVER_MIN - avant) * 60 + maintenant.second();
      afficherRuban(couleurLever(ecoule * 1000L / (DUREE_LEVER_MIN * 60L)));
    } else afficherRuban(0);
  }

  // ----- sonnerie : bips de 200 ms, arrêt seul après 5 minutes -----
  if (sonnerie) {
    if ((millis() / 200) % 2) tone(PIN_BUZZER, 2000);
    else noTone(PIN_BUZZER);
    if (millis() - debutSonnerie > DUREE_SONNERIE_MIN * 60000UL) {
      sonnerie = false;
      arreteAujourdhui = true;
      noTone(PIN_BUZZER);
      afficherRuban(0);
    }
  }

  // ----- affichage : heure (deux-points qui clignotent) ou valeur en réglage (la partie réglée clignote) -----
  bool demi = (millis() / 500) % 2;
  bool reveil = mode == REGLE_REVEIL_H || mode == REGLE_REVEIL_M;
  int valeur = reveil ? reveilH * 100 + reveilM : maintenant.hour() * 100 + maintenant.minute();
  uint8_t seg[4];
  for (uint8_t i = 0; i < 4; i++) {
    int puissance = (i == 0) ? 1000 : (i == 1) ? 100 : (i == 2) ? 10 : 1;
    seg[i] = afficheur.encodeDigit((valeur / puissance) % 10);
  }
  if (!demi && (mode == REGLE_HEURES || mode == REGLE_REVEIL_H)) seg[0] = seg[1] = 0;   // heures masquées
  if (!demi && (mode == REGLE_MINUTES || mode == REGLE_REVEIL_M)) seg[2] = seg[3] = 0;  // minutes masquées
  if (mode != HEURE || demi) seg[1] |= 0x80;  // deux-points
  afficheur.setSegments(seg);
}
