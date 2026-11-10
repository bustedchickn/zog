defmodule ZogWeb.ErrorJSONTest do
  use ZogWeb.ConnCase, async: true

  test "renders 404" do
    assert ZogWeb.ErrorJSON.render("404.json", %{}) == %{errors: %{detail: "Not Found"}}
  end

  test "renders 500" do
    assert ZogWeb.ErrorJSON.render("500.json", %{}) ==
             %{errors: %{detail: "Internal Server Error"}}
  end
end
