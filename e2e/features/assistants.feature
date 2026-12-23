Feature: Using qando from an AI assistant
  As an organizer who uses Claude or ChatGPT,
  I want one page that says how to connect qando, what to ask for and what to do when it fails,
  so that I can organize from my assistant without anyone's help.

  Scenario: Anyone reads the page at its own address
    When I open "/assistants"
    Then I see the heading "qando en tu IA"
    And the tab title is "qando en tu IA | qando"
    And I see "soporte@qando.app"

  Scenario: A visitor reaches it from the landing
    When I open the home page
    And I follow the link "Cómo se conecta y qué puede hacer"
    Then I see the heading "qando en tu IA"
