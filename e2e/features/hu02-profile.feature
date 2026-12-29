@HU02
Feature: The account's name
  As a signed-in organizer, I want to see my name and email and change my name,
  so that my events show the name I choose.

  Background:
    Given today is "2026-06-15" in "Europe/Madrid"
    And I am signed in as "ana@example.com" with the name "Ana"

  Scenario: The account menu shows my name and email
    When I open the account menu
    Then I see the name "Ana" over the email "ana@example.com"

  Scenario: A new name reaches every event, those already created too
    Given I own the event "Cena de verano"
    When I change my name to "Ana María" in the account menu
    Then the account menu shows "Ana María", also after a reload
    And the voting page of "Cena de verano" says "Ana María ha propuesto unas fechas." to a participant

  Scenario Outline: An invalid name is not saved
    When I change my name to "<name>" in the account menu
    Then the account menu says what the name lacks
    And after a reload the account menu shows "Ana"

    Examples:
      | name |
      |      |
      | A    |

  Scenario: An account without a name takes one in the menu
    Given I am signed in as "bea@example.com"
    When I open the account menu
    Then I see the name "Sin nombre" over the email "bea@example.com"
    When I change my name to "Bea" in the account menu
    Then the account menu shows "Bea", also after a reload

  Scenario: A name changed in another tab is learned when this one comes back to the front
    Given I have opened the creation wizard
    And the header shows that I am signed in as "Ana"
    When I change my name to "Ana María" in another tab
    Then the header shows that I am signed in as "Ana María"
    And the account menu shows "Ana María"
